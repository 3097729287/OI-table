import json
import logging
import os
import re
import shutil
import uuid
from pathlib import Path
from zipfile import BadZipFile

from .errors import ApiError
from .identity import PACKAGE_KINDS, package_key, valid_package_id
from .package import FORMAT_VERSION, MAX_UPLOAD, dependencies_from, read_taxonomy, safe_version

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


def write_json(destination, value):
    atomic_write(destination, json.dumps(value, ensure_ascii=True).encode("utf-8"))


class LibraryStore:
    def __init__(self, root):
        self._root = Path(root)
        self._root.mkdir(parents=True, exist_ok=True)
        self._publication = self._root / ".publication.json"

    @staticmethod
    def _zip_name(metadata):
        return metadata["sha256"] + ".zip"

    def _directory(self, library_id):
        return self._root / f"library-{package_key(library_id)}"

    def _zip_path(self, metadata):
        return self._directory(metadata["libraryId"]) / self._zip_name(metadata)

    def load_catalog(self):
        self._finish_publication()
        catalog = {}
        for directory in self._root.iterdir():
            if not directory.is_dir() or directory.is_symlink():
                continue
            if DELETED_NAME.fullmatch(directory.name):
                shutil.rmtree(directory)
                continue
            if not directory.name.startswith("library-"):
                continue
            library_id = directory.name.removeprefix("library-").replace("~", "/")
            if not valid_package_id(library_id):
                continue
            manifest = directory / "metadata.json"
            if not manifest.exists():
                # An upload can stop after writing the ZIP and before publishing metadata.
                self._clean(directory, None)
                continue
            try:
                metadata = json.loads(manifest.read_text(encoding="utf-8"))
                if metadata.get("formatVersion") != FORMAT_VERSION or metadata.get("kind") not in PACKAGE_KINDS:
                    raise ValueError("This development build needs a fresh catalog data directory")
                zip_name = self._zip_name(metadata)
                package = directory / zip_name
                metadata.setdefault("enabled", True)
                if (metadata["libraryId"] != library_id or not safe_version(metadata["releaseVersion"])
                        or type(metadata["enabled"]) is not bool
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

    def _finish_publication(self):
        try:
            metadata = json.loads(self._publication.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return
        for item in metadata:
            write_json(self._directory(item["libraryId"]) / "metadata.json", item)
        self._publication.unlink()
        for item in metadata:
            library_id = item["libraryId"]
            try:
                self._clean(self._directory(library_id), self._zip_name(item))
            except OSError:
                logging.exception("无法清理 %s 的旧文件，重启时将再次清理。", library_id)

    def save_batch(self, packages):
        self._finish_publication()
        staged = []
        try:
            for metadata, data in packages:
                directory = self._directory(metadata["libraryId"])
                directory.mkdir(exist_ok=True)
                destination = directory / self._zip_name(metadata)
                if not destination.exists():
                    atomic_write(destination, data)
                    staged.append(destination)
            # 写入日志后整批发行版生效，重启时续写尚未落盘的元数据。
            write_json(self._publication, [metadata for metadata, _ in packages])
        except OSError:
            for destination in staged:
                try:
                    destination.unlink(missing_ok=True)
                except OSError:
                    logging.exception("无法清理待发布的 ZIP %s。", destination)
            raise
        try:
            self._finish_publication()
        except OSError:
            logging.exception("发布已登记，待下次写入或重启时完成题库元数据保存。")

    def read_zip(self, metadata):
        return self._zip_path(metadata).read_bytes()

    def read_taxonomy(self, metadata):
        try:
            return read_taxonomy(self._zip_path(metadata))
        except (ApiError, BadZipFile, OSError, ValueError, KeyError) as error:
            raise ApiError(500, "library_taxonomy_unavailable", "无法读取题包的归档和标签。") from error

    def save_download_state(self, metadata):
        self._finish_publication()
        write_json(self._directory(metadata["libraryId"]) / "metadata.json", metadata)

    def detach(self, library_id):
        directory = self._root / f".deleted-{uuid.uuid4().hex}"
        self._directory(library_id).rename(directory)
        return directory

    def _reservation_path(self, library_id):
        return self._root / f"identity-{package_key(library_id)}.json"

    def reserve_identity(self, metadata):
        self._finish_publication()
        identity = {field: metadata[field] for field in (
            "kind", "releaseVersion", "sha256", "contentSha256", "nodeIds", "retiredNodeIds",
        ) if field in metadata}
        write_json(self._reservation_path(metadata["libraryId"]), identity)

    def reserved_identity(self, library_id):
        try:
            return json.loads(self._reservation_path(library_id).read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None

    @staticmethod
    def purge(directory):
        shutil.rmtree(directory)
