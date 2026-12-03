import hashlib
import json
from threading import Lock

from .dependencies import dependents, install_plan, validate_graph
from .errors import ApiError
from .package import read_package, valid_id


class LibraryService:
    def __init__(self, store):
        self._store = store
        self._catalog = store.load_catalog()
        validate_graph(self._catalog, self._catalog)
        self._lock = Lock()

    def _find(self, library_id):
        metadata = self._catalog.get(library_id) if valid_id(library_id) else None
        if metadata is None:
            raise ApiError(404, "library_not_found", "找不到题库。", libraryId=library_id)
        return metadata

    def list(self):
        with self._lock:
            return [self._catalog[key] for key in sorted(self._catalog)]

    def get(self, library_id):
        with self._lock:
            return self._find(library_id)

    def plan(self, library_id):
        with self._lock:
            self._find(library_id)
            return install_plan(self._catalog, library_id)

    def publish(self, data):
        metadata = read_package(data)
        library_id = metadata["libraryId"]
        with self._lock:
            previous = self._catalog.get(library_id)
            if previous is not None:
                if metadata["authorId"] != previous["authorId"]:
                    raise ApiError(409, "author_conflict", "更新须沿用题库的整理者 ID。")
                if metadata["releaseVersion"] < previous["releaseVersion"]:
                    raise ApiError(409, "stale_release", "旧发行版不能覆盖当前版本。")
                if metadata["releaseVersion"] == previous["releaseVersion"]:
                    if metadata["sha256"] != previous["sha256"]:
                        raise ApiError(409, "release_conflict", "同一发行版本的 ZIP 内容不同。")
                    return False, previous, install_plan(self._catalog, library_id)

            validate_graph({**self._catalog, library_id: metadata}, [library_id])
            self._store.save(metadata, data)
            self._catalog[library_id] = metadata
            return previous is None, metadata, install_plan(self._catalog, library_id)

    def download(self, library_id, digest):
        with self._lock:
            metadata = self._find(library_id)
            if digest is not None and digest != metadata["sha256"]:
                raise ApiError(409, "release_changed", "计划中的题包已更新，请重新获取安装计划。")
            return metadata, self._store.read_zip(metadata)

    def _deletion(self, library_id):
        metadata = self._find(library_id)
        affected = dependents(self._catalog, library_id)
        state = [metadata["sha256"], [(item, self._catalog[item]["sha256"]) for item in affected]]
        etag = '"' + hashlib.sha256(json.dumps(state).encode("utf-8")).hexdigest() + '"'
        return {
            "libraryId": library_id,
            "affectedLibraries": affected,
            "message": "删除将永久移除这个题库的 ZIP 和元数据。依赖它的题库将缺少前置。",
        }, etag

    def deletion(self, library_id):
        with self._lock:
            return self._deletion(library_id)

    def delete(self, library_id, confirmation):
        with self._lock:
            preview, etag = self._deletion(library_id)
            if confirmation != etag:
                raise ApiError(412 if confirmation else 428, "confirmation_required", "请读取当前删除提示后再确认。")
            directory = self._store.detach(library_id)
            del self._catalog[library_id]
            self._store.purge(directory)
            return preview
