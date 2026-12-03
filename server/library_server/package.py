import hashlib
import io
import json
import re
import stat
import zipfile
import zlib

from .errors import ApiError

MAX_UPLOAD = 40 * 1024 * 1024
MAX_CONTENT = 32 * 1024 * 1024
MAX_ENTRIES = 32_768
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")


def valid_id(value):
    return isinstance(value, str) and ID.fullmatch(value) is not None


def safe_version(value):
    return type(value) is int and 1 <= value <= 2**53 - 1


def invalid(message):
    return ApiError(422, "invalid_package", message)


def read_json(archive, name):
    def object_from_pairs(pairs):
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise invalid(f"{name} 含有重复字段。")
        return fields

    value = json.loads(archive.read(name).decode("utf-8"), object_pairs_hook=object_from_pairs)
    if not isinstance(value, dict):
        raise invalid(f"{name} 必须是 JSON 对象。")
    return value


def localized(value):
    return (
        isinstance(value, dict)
        and bool(value)
        and value.keys() <= {"zhCN", "en"}
        and all(isinstance(label, str) and label.strip() for label in value.values())
    )


def dependencies_from(cloud):
    dependencies = cloud.get("dependencies", [])
    if not isinstance(dependencies, list):
        raise invalid("dependencies 必须是数组。")
    by_id = {}
    for dependency in dependencies:
        if not isinstance(dependency, dict) or dependency.keys() - {"libraryId", "minReleaseVersion"}:
            raise invalid("每项依赖需声明 libraryId，可选 minReleaseVersion。")
        library_id = dependency.get("libraryId")
        version = dependency.get("minReleaseVersion", 1)
        if not valid_id(library_id) or not safe_version(version) or library_id in by_id:
            raise invalid("依赖的库 ID 或最低版本无效，或者库 ID 重复。")
        by_id[library_id] = version
    return [{"libraryId": library_id, "minReleaseVersion": by_id[library_id]} for library_id in sorted(by_id)]


def inspect_entries(archive):
    entries = archive.infolist()
    if len(entries) > MAX_ENTRIES:
        raise invalid("ZIP 条目过多。")
    paths = {}
    total = 0
    for entry in entries:
        path = entry.orig_filename.removesuffix("/")
        parts = path.split("/")
        if len(path) > 1024 or any(
            part in {"", ".", ".."} or re.search(r'[<>:"\\|?*\x00-\x1f]', part) for part in parts
        ):
            raise invalid("ZIP 含有无效路径。")
        key = path.lower()
        if key in paths:
            raise invalid("ZIP 含有重复路径。")
        directory = entry.is_dir()
        mode = stat.S_IFMT(entry.external_attr >> 16)
        allowed_mode = stat.S_IFDIR if directory else stat.S_IFREG
        if (mode not in (0, allowed_mode) or entry.external_attr & 0x400
                or entry.flag_bits & 1 or (directory and entry.file_size)):
            raise invalid("ZIP 只支持普通目录和文件。")
        if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise invalid("ZIP 只支持 Stored 和 Deflate 压缩。")
        total += entry.file_size + len(path.encode("utf-8"))
        if total > MAX_CONTENT:
            raise invalid("ZIP 解压后的文件和路径总计不能超过 32 MiB。")
        paths[key] = directory

    for path in paths:
        parent = path
        while "/" in parent:
            parent = parent.rsplit("/", 1)[0]
            if paths.get(parent) is False:
                raise invalid("ZIP 中的文件不能同时作为目录。")
    return [entry.filename for entry in entries if not entry.is_dir()]


def read_package(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            paths = inspect_entries(archive)
            manifests = [path for path in paths if path.split("/")[-1] == "manifest.json"]
            if len(manifests) != 1:
                raise invalid("每个云端 ZIP 必须恰好包含一个 manifest.json。")
            manifest_path = manifests[0]
            prefix = manifest_path.removesuffix("manifest.json")
            if any(path != manifest_path and path.startswith(prefix) and not path.endswith(".md")
                   for path in paths):
                raise invalid("题库目录只接受 manifest.json 和 Markdown 文件。请将 cloud.json 放在 ZIP 外层。")
            manifest = read_json(archive, manifest_path)
            cloud = read_json(archive, "cloud.json") if "cloud.json" in paths else {}
            if cloud.keys() - {"dependencies"}:
                raise invalid("cloud.json 包含未知字段。")
            for path in paths:
                if path.startswith(prefix) and path.endswith(".md"):
                    archive.read(path).decode("utf-8")
    except (zipfile.BadZipFile, EOFError, UnicodeError, ValueError, RecursionError, zlib.error) as error:
        raise invalid("ZIP 已损坏，或清单及 Markdown 不是有效的 UTF-8 内容。") from error

    library_id = manifest.get("libraryId")
    author_id = manifest.get("authorId")
    version = manifest.get("releaseVersion")
    if (type(manifest.get("formatVersion")) is not int or manifest["formatVersion"] != 1
            or not valid_id(library_id) or not valid_id(author_id) or not safe_version(version)
            or not localized(manifest.get("name"))):
        raise invalid("清单的格式版本、库 ID、整理者 ID、发行版本或名称无效。")
    if manifest.get("complete") is not True:
        raise invalid("云端发行版须为完整快照，清单需要 complete: true。")
    problems = manifest.get("problems")
    if not isinstance(problems, list):
        raise invalid("清单需要 problems 数组。")
    author_name = manifest.get("authorName")
    if author_name is not None and not localized(author_name):
        raise invalid("整理者名称无效。")
    return {
        "formatVersion": 1,
        "libraryId": library_id,
        "name": manifest["name"],
        "authorId": author_id,
        "authorName": author_name,
        "releaseVersion": version,
        "problemCount": len(problems),
        "dependencies": dependencies_from(cloud),
        "sizeBytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }
