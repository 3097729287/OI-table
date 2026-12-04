import hashlib
import json
from threading import Lock

from .dependencies import dependents, downloadable_catalog, install_plan, validate_graph
from .errors import ApiError
from .identity import valid_package_id, validate_mounts
from .package import read_packages


class LibraryService:
    def __init__(self, store):
        self._store = store
        self._set_catalog(store.load_catalog())
        validate_mounts(self._catalog, self._catalog)
        self._lock = Lock()

    def _set_catalog(self, catalog):
        public = downloadable_catalog(catalog)
        self._catalog = catalog
        self._public_catalog = public

    @staticmethod
    def _find(catalog, library_id):
        metadata = catalog.get(library_id) if valid_package_id(library_id) else None
        if metadata is None:
            raise ApiError(404, "library_not_found", "找不到题库。", libraryId=library_id)
        return metadata

    def list(self):
        with self._lock:
            return [self._public_catalog[key] for key in sorted(self._public_catalog)]

    def get(self, library_id):
        with self._lock:
            metadata = self._find(self._public_catalog, library_id)
            return {**metadata, "taxonomy": self._taxonomy(metadata, self._public_catalog)}

    def _taxonomy(self, metadata, catalog):
        taxonomy = self._store.read_taxonomy(metadata)
        minimum_versions = {item["libraryId"]: item["minReleaseVersion"] for item in metadata["dependencies"]}
        mounts = metadata.get("mounts", {})
        target_nodes = {}

        def mounted_nodes(field):
            result = []
            for alias, reference in mounts.get(field, {}).items():
                package_id = reference["packageId"]
                key = (package_id, field)
                if key not in target_nodes:
                    target = catalog.get(package_id)
                    nodes = []
                    if target is not None and target["releaseVersion"] >= minimum_versions[package_id]:
                        nodes = self._store.read_taxonomy(target)[field]
                    target_nodes[key] = {node["id"]: node for node in nodes}
                node = target_nodes[key].get(reference["nodeId"])
                result.append({
                    "id": alias, **reference, "name": node["name"] if node else None,
                    "parentId": node["parentId"] if node else None,
                })
            return result

        return {**taxonomy, "mountedArchives": mounted_nodes("archives"), "mountedTags": mounted_nodes("tags")}

    def plan(self, library_id):
        with self._lock:
            self._find(self._public_catalog, library_id)
            return install_plan(self._public_catalog, [library_id])

    def _admin_metadata(self, library_id):
        metadata = self._find(self._catalog, library_id)
        return {**metadata, "available": library_id in self._public_catalog}

    def admin_list(self):
        with self._lock:
            return [self._admin_metadata(key) for key in sorted(self._catalog)]

    def admin_get(self, library_id):
        with self._lock:
            metadata = self._admin_metadata(library_id)
            return {**metadata, "taxonomy": self._taxonomy(metadata, self._catalog)}

    def admin_plan(self, library_id):
        with self._lock:
            self._find(self._catalog, library_id)
            return install_plan(self._catalog, [library_id])

    def set_download_enabled(self, library_id, enabled):
        with self._lock:
            previous = self._find(self._catalog, library_id)
            if previous["enabled"] != enabled:
                updated = {**previous, "enabled": enabled}
                try:
                    self._store.save_download_state(updated)
                except OSError as error:
                    raise ApiError(500, "publication_storage", "无法保存题库下载状态。") from error
                self._set_catalog({**self._catalog, library_id: updated})
            return self._admin_metadata(library_id)

    def _prepare_release(self, metadata, previous):
        library_id = metadata["libraryId"]
        identity = previous or self._store.reserved_identity(library_id)
        if identity is not None:
            if metadata["kind"] != identity["kind"]:
                raise ApiError(409, "kind_conflict", "更新须沿用题库的包类型。", libraryId=library_id)
            if metadata["releaseVersion"] < identity["releaseVersion"]:
                raise ApiError(409, "stale_release", "旧发行版不能覆盖当前版本。", libraryId=library_id)
            if metadata["releaseVersion"] == identity["releaseVersion"]:
                if metadata["sha256"] != identity["sha256"]:
                    previous_content = identity.get("contentSha256")
                    if previous_content is None and previous is not None:
                        [(stored, _)] = read_packages(self._store.read_zip(previous))
                        previous_content = stored["contentSha256"]
                    if metadata["contentSha256"] != previous_content:
                        raise ApiError(409, "release_conflict", "同一发行版本的题包内容不同。", libraryId=library_id)
                if previous is not None:
                    return False

        nodes = set(metadata["nodeIds"])
        retired = set(identity.get("retiredNodeIds", [])) if identity else set()
        reused = nodes & retired
        if reused:
            raise ApiError(409, "retired_node", "不能复用已退役的归档或标签节点 ID。",
                           libraryId=library_id, nodeIds=sorted(reused))
        if identity and metadata["kind"] != "problem-library":
            retired.update(set(identity["nodeIds"]) - nodes)
        metadata["retiredNodeIds"] = sorted(retired)
        metadata["enabled"] = previous["enabled"] if previous is not None else True
        return True

    def publish(self, data):
        packages = read_packages(data)
        library_ids = [metadata["libraryId"] for metadata, _ in packages]
        with self._lock:
            catalog = self._catalog.copy()
            changes = []
            for metadata, zip_bytes in packages:
                library_id = metadata["libraryId"]
                if self._prepare_release(metadata, catalog.get(library_id)):
                    catalog[library_id] = metadata
                    changes.append((metadata, zip_bytes))

            validate_graph(catalog, library_ids)
            validate_mounts(catalog, [*library_ids, *dependents(catalog, *library_ids)])
            plan = install_plan(catalog, library_ids)
            created = any(library_id not in self._catalog for library_id in library_ids)
            if changes:
                try:
                    self._store.save_batch(changes)
                except OSError as error:
                    raise ApiError(500, "publication_storage", "无法写入题库，当前发布未生效。") from error
                self._set_catalog(catalog)
            return created, [self._admin_metadata(library_id) for library_id in library_ids], plan

    def download(self, library_id, digest):
        with self._lock:
            metadata = self._find(self._public_catalog, library_id)
            if digest is not None and digest != metadata["sha256"]:
                raise ApiError(409, "release_changed", "计划中的题包已更新，请重新获取安装计划。")
            return metadata, self._store.read_zip(metadata)

    def _deletion(self, library_id):
        metadata = self._find(self._catalog, library_id)
        affected = dependents(self._catalog, library_id)
        state = [metadata["sha256"], [(item, self._catalog[item]["sha256"]) for item in affected]]
        etag = '"' + hashlib.sha256(json.dumps(state).encode("utf-8")).hexdigest() + '"'
        return {
            "libraryId": library_id,
            "affectedLibraries": affected,
            "message": "删除将永久移除题库的 ZIP 和发布元数据。依赖项将缺少前置，已占用的包及节点 ID 会保留登记。",
        }, etag

    def deletion(self, library_id):
        with self._lock:
            return self._deletion(library_id)

    def delete(self, library_id, confirmation):
        with self._lock:
            preview, etag = self._deletion(library_id)
            if confirmation != etag:
                raise ApiError(412 if confirmation else 428, "confirmation_required", "请读取当前删除提示后再确认。")
            self._store.reserve_identity(self._catalog[library_id])
            directory = self._store.detach(library_id)
            catalog = self._catalog.copy()
            del catalog[library_id]
            self._set_catalog(catalog)
            self._store.purge(directory)
            return preview
