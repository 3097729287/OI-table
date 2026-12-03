import re

from .errors import ApiError

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
MOUNT_KINDS = {"archives": "archive-library", "tags": "tag-library"}
BASE_NODE_FIELDS = {kind: field for field, kind in MOUNT_KINDS.items()}
PACKAGE_KINDS = ("problem-library", *BASE_NODE_FIELDS)


def valid_id(value):
    return isinstance(value, str) and ID.fullmatch(value) is not None


def valid_package_id(value):
    if not isinstance(value, str):
        return False
    parts = value.split("/")
    return len(parts) == 2 and all(valid_id(part) for part in parts)


def package_key(library_id):
    return library_id.replace("/", "~")


def invalid(message):
    return ApiError(422, "invalid_package", message)


def localized(value):
    return (
        isinstance(value, dict)
        and bool(value)
        and value.keys() <= {"zhCN", "en"}
        and all(isinstance(label, str) and label.strip() for label in value.values())
    )


def read_nodes(manifest, field):
    definitions = manifest.get(field, [])
    if not isinstance(definitions, list):
        raise invalid(f"{field} 必须是数组。")
    ordered = field == "archives"
    allowed = {"id", "name", "parentId", "sortOrder"} if ordered else {"id", "name", "parentId"}
    nodes = {}
    for node in definitions:
        node_id = node.get("id") if isinstance(node, dict) else None
        if not valid_id(node_id) or node_id in nodes:
            raise invalid(f"{field} 的节点 ID 无效或重复。")
        name = node.get("name")
        parent = node.get("parentId")
        if node.keys() - allowed or not localized(name) or (parent is not None and not valid_id(parent)):
            raise invalid(f"{field} 的节点 {node_id} 含有无效字段、名称或父节点 ID。")
        item = {"id": node_id, "name": {key: label.strip() for key, label in name.items()}, "parentId": parent}
        if ordered:
            sort_order = node.get("sortOrder", 0)
            if type(sort_order) is not int or not -(2**31) <= sort_order < 2**31:
                raise invalid(f"归档节点 {node_id} 的 sortOrder 无效。")
            item["sortOrder"] = sort_order
        nodes[node_id] = item

    complete = set()
    for node_id in nodes:
        active = set()
        current = node_id
        while current is not None and current not in complete:
            if current in active:
                raise invalid(f"{field} 的父子关系含有循环。")
            if current not in nodes:
                raise invalid(f"{field} 找不到父节点 {current}。")
            active.add(current)
            current = nodes[current]["parentId"]
        complete.update(active)
    return nodes


def read_identity(manifest, dependencies):
    kind = manifest.get("kind")
    if kind not in PACKAGE_KINDS:
        raise invalid("包类型无效。")
    base_field = BASE_NODE_FIELDS.get(kind)
    if base_field is not None:
        content_fields = {"problems", "dependencies", "mounts", *MOUNT_KINDS}
        if manifest.keys() & content_fields != {base_field}:
            raise invalid(f"{kind} 的清单在包信息之外只能填写 {base_field}。")
        return {"kind": kind, "nodeIds": sorted(read_nodes(manifest, base_field)), "mounts": {}}

    problems = manifest.get("problems")
    if not isinstance(problems, list):
        raise invalid("题目包需要 problems 数组。")
    nodes = {field: read_nodes(manifest, field).keys() for field in MOUNT_KINDS}
    library_id = manifest["libraryId"]
    required = {dependency["libraryId"] for dependency in dependencies}
    if library_id in required:
        raise invalid("题包不能依赖自身。")

    mounts = manifest.get("mounts", {})
    if not isinstance(mounts, dict) or mounts.keys() - MOUNT_KINDS.keys():
        raise invalid("挂载声明无效。")
    for field, references in mounts.items():
        if not isinstance(references, dict):
            raise invalid(f"挂载的 {field} 必须是对象。")
        for alias, target in references.items():
            if alias in nodes[field]:
                raise invalid(f"挂载 ID {alias} 与本地 {field} 定义重复。")
            if (not valid_id(alias) or not isinstance(target, dict)
                    or target.keys() != {"packageId", "nodeId"} or not valid_id(target["nodeId"])
                    or not valid_package_id(target["packageId"]) or target["packageId"] not in required):
                raise invalid(f"挂载 {alias} 需要有效的本地 ID 和已声明的目标依赖。")

    archive_ids = nodes["archives"] | mounts.get("archives", {}).keys()
    tag_ids = nodes["tags"] | mounts.get("tags", {}).keys()
    for problem in problems:
        if not isinstance(problem, dict):
            raise invalid("每道题目必须是 JSON 对象。")
        archive_id = problem.get("archiveId")
        if archive_id is not None and (not valid_id(archive_id) or archive_id not in archive_ids):
            raise invalid(f"题目引用了未声明的归档 ID {archive_id}。")
        tags = problem.get("tags", [])
        if not isinstance(tags, list) or any(not valid_id(tag) or tag not in tag_ids for tag in tags):
            raise invalid("题目引用了未声明的标签 ID。")
    return {"kind": kind, "nodeIds": [], "mounts": mounts}


def validate_mounts(catalog, library_ids):
    node_ids_by_package = {}
    for library_id in library_ids:
        metadata = catalog[library_id]
        minimum = {item["libraryId"]: item["minReleaseVersion"] for item in metadata["dependencies"]}
        for field, mounts in metadata.get("mounts", {}).items():
            for reference in mounts.values():
                package_id = reference["packageId"]
                target = catalog.get(package_id)
                if target is None or target["releaseVersion"] < minimum[package_id]:
                    continue
                node_id = reference["nodeId"]
                if package_id not in node_ids_by_package:
                    node_ids_by_package[package_id] = set(target.get("nodeIds", []))
                if target.get("kind") != MOUNT_KINDS[field] or node_id not in node_ids_by_package[package_id]:
                    raise ApiError(409, "invalid_mount", f"{library_id} 引用的节点 {package_id}:{node_id} 不存在或类型不符。",
                                   libraryId=library_id, packageId=package_id, nodeId=node_id)
