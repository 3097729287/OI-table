import json
import logging
import os
import re
import shutil
import uuid
from pathlib import Path

from .errors import ApiError
from .package import MAX_UPLOAD, dependencies_from, safe_version, valid_id

ZIP_NAME = re.compile(r"[a-f0-9]{64}\.zip")
DELETED_NAME = re.compile(r"\.deleted-[a-f0-9]{32}")


def atomic_write(destination, data):
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    try:
        with temporary.open("wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


class LibraryStore:
    def __init__(self, root):
        self._root = Path(root)
        self._root.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _zip_name(metadata):
        return metadata["sha256"] + ".zip"

    def _directory(self, library_id):
        return self._root / f"library-{library_id}"

    def load_catalog(self):
        catalog = {}
        for directory in self._root.iterdir():
            if not directory.is_dir() or directory.is_symlink():
                continue
            if DELETED_NAME.fullmatch(directory.name):
                shutil.rmtree(directory)
                continue
            if not directory.name.startswith("library-"):
                continue
            library_id = directory.name.removeprefix("library-")
            if not valid_id(library_id):
                continue
            manifest = directory / "metadata.json"
            if not manifest.exists():
                # An upload can stop after writing the ZIP and before publishing metadata.
                self._clean(directory, None)
                continue
            try:
                metadata = json.loads(manifest.read_text(encoding="utf-8"))
                zip_name = self._zip_name(metadata)
                package = directory / zip_name
                if (metadata["libraryId"] != library_id or not safe_version(metadata["releaseVersion"])
                        or dependencies_from(metadata) != metadata["dependencies"]
                        or not ZIP_NAME.fullmatch(zip_name) or not package.is_file()
                        or not 0 < metadata["sizeBytes"] <= MAX_UPLOAD
                        or package.stat().st_size != metadata["sizeBytes"]):
                    raise ValueError("Invalid metadata or missing ZIP")
            except (ValueError, TypeError, KeyError, OSError, ApiError) as error:
                raise RuntimeError(f"无法恢复题库元数据 {manifest}") from error
            catalog[library_id] = metadata
            self._clean(directory, zip_name)
        return catalog

    @staticmethod
    def _clean(directory, active):
        for child in directory.iterdir():
            name = child.name
            managed = (ZIP_NAME.fullmatch(name) or name == "metadata.json.tmp"
                       or name.endswith(".tmp") and ZIP_NAME.fullmatch(name.removesuffix(".tmp")))
            if managed and name != active:
                child.unlink()

    def save(self, metadata, data):
        directory = self._directory(metadata["libraryId"])
        directory.mkdir(exist_ok=True)
        zip_name = self._zip_name(metadata)
        encoded = json.dumps(metadata, ensure_ascii=True).encode("utf-8")
        atomic_write(directory / zip_name, data)
        atomic_write(directory / "metadata.json", encoded)
        try:
            self._clean(directory, zip_name)
        except OSError:
            logging.exception("无法清理 %s 的旧文件，重启时将再次清理。", metadata["libraryId"])

    def read_zip(self, metadata):
        return (self._directory(metadata["libraryId"]) / self._zip_name(metadata)).read_bytes()

    def detach(self, library_id):
        directory = self._root / f".deleted-{uuid.uuid4().hex}"
        self._directory(library_id).rename(directory)
        return directory

    @staticmethod
    def purge(directory):
        shutil.rmtree(directory)
