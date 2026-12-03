import hashlib
import io
import json
import re
import stat
import zipfile
import zlib

from .identity import MOUNT_KINDS, invalid, localized, read_identity, read_nodes, valid_package_id

MAX_UPLOAD = 40 * 1024 * 1024
MAX_CONTENT = 32 * 1024 * 1024
MAX_ENTRIES = 32_768
MAX_BATCH_CONTENT = MAX_CONTENT * 4
MAX_BATCH_ENTRIES = MAX_ENTRIES * 4
FORMAT_VERSION = 1
MANIFEST_PATH = "manifest.json"
MANIFEST_FIELDS = {
    "formatVersion", "kind", "libraryId", "name", "authorName", "releaseVersion",
    "dependencies", "mounts", "archives", "tags", "problems",
}


def safe_version(value):
    return type(value) is int and 1 <= value <= 2**53 - 1


def read_json(data, name):
    def object_from_pairs(pairs):
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise invalid(f"{name} 含有重复字段。")
        return fields

    value = json.loads(data.decode("utf-8-sig"), object_pairs_hook=object_from_pairs)
    if not isinstance(value, dict):
        raise invalid(f"{name} 必须是 JSON 对象。")
    return value


def read_taxonomy(path):
    with zipfile.ZipFile(path) as archive:
        [manifest_path] = [name for name in archive.namelist() if name.rsplit("/", 1)[-1] == MANIFEST_PATH]
        manifest = read_json(archive.read(manifest_path), manifest_path)

    return {field: list(read_nodes(manifest, field).values()) for field in MOUNT_KINDS}


def dependencies_from(metadata):
    dependencies = metadata.get("dependencies", [])
    if not isinstance(dependencies, list):
        raise invalid("dependencies 必须是数组。")
    by_id = {}
    for dependency in dependencies:
        if not isinstance(dependency, dict) or dependency.keys() - {"libraryId", "minReleaseVersion"}:
            raise invalid("每项依赖需声明 libraryId，可选 minReleaseVersion。")
        library_id = dependency.get("libraryId")
        version = dependency.get("minReleaseVersion", 1)
        if not valid_package_id(library_id) or not safe_version(version) or library_id in by_id:
            raise invalid("依赖的库 ID 或最低版本无效，或者库 ID 重复。")
        by_id[library_id] = version
    return [{"libraryId": library_id, "minReleaseVersion": by_id[library_id]} for library_id in sorted(by_id)]


def inspect_entries(archive):
    entries = archive.infolist()
    if len(entries) > MAX_BATCH_ENTRIES:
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
        if total > MAX_BATCH_CONTENT:
            raise invalid("ZIP 解压后的文件和路径总计不能超过 128 MiB。")
        paths[key] = directory

    for path in paths:
        parent = path
        while "/" in parent:
            parent = parent.rsplit("/", 1)[0]
            if paths.get(parent) is False:
                raise invalid("ZIP 中的文件不能同时作为目录。")
    return [entry for entry in entries if not entry.is_dir()]


def ancestors(path):
    while path:
        path = path.rpartition("/")[0]
        yield path


def package_members(entries):
    roots = {}
    for entry in entries:
        path = entry.filename
        if path == "cloud.json":
            raise invalid("请将依赖声明写入 manifest.json。")
        parent, _, filename = path.rpartition("/")
        if filename == MANIFEST_PATH:
            roots[parent.lower()] = parent
    if not roots:
        raise invalid("ZIP 中找不到 manifest.json。")
    for root in roots.values():
        if any(parent.lower() in roots for parent in ancestors(root)):
            raise invalid(f"题包目录不能互相嵌套：{root}。")

    groups = {root: [] for root in sorted(roots.values())}
    for entry in entries:
        for parent in ancestors(entry.filename):
            root = roots.get(parent.lower())
            if root is None:
                continue
            if parent != root:
                raise invalid(f"ZIP 中文件路径的大小写与题包目录不一致：{entry.filename}。")
            relative = entry.filename[len(root) + bool(root):]
            if relative != MANIFEST_PATH and not relative.endswith(".md"):
                raise invalid(f"题库目录只接受 manifest.json 和 Markdown 文件：{entry.filename}。")
            groups[root].append((relative, entry))
            break
    return groups


def pack_files(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name, content in files.items():
            # 固定文件顺序、时间戳和属性，使拆包结果可重复下载。
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED)
    return stream.getvalue()


def content_digest(files):
    digest = hashlib.sha256()
    for name, content in files.items():
        path = name.encode("utf-8")
        digest.update(len(path).to_bytes(4, "big"))
        digest.update(path)
        digest.update(len(content).to_bytes(8, "big"))
        digest.update(content)
    return digest.hexdigest()


def read_packages(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            groups = package_members(inspect_entries(archive))
            packages = []
            seen_ids = set()
            for members in groups.values():
                size = sum(entry.file_size + len(name.encode("utf-8")) for name, entry in members)
                if len(members) > MAX_ENTRIES or size > MAX_CONTENT:
                    raise invalid("单个题包最多包含 32768 个文件和 32 MiB 的文件及路径。")
                files = {name: archive.read(entry) for name, entry in sorted(members)}
                for name, content in files.items():
                    if name.endswith(".md"):
                        content.decode("utf-8")
                manifest = read_json(files[MANIFEST_PATH], MANIFEST_PATH)
                zip_bytes = data if len(groups) == 1 else pack_files(files)
                if len(zip_bytes) > MAX_UPLOAD:
                    raise invalid("单个题包的下载 ZIP 不能超过 40 MiB。")
                metadata = package_metadata(manifest, zip_bytes, content_digest(files))
                library_id = metadata["libraryId"]
                if library_id in seen_ids:
                    raise invalid(f"ZIP 中包含重复的题包 ID：{library_id}。")
                seen_ids.add(library_id)
                packages.append((metadata, zip_bytes))
            return packages
    except (zipfile.BadZipFile, EOFError, UnicodeError, ValueError, RecursionError, zlib.error) as error:
        raise invalid("ZIP 已损坏，或清单及 Markdown 不是有效的 UTF-8 内容。") from error


def package_metadata(manifest, data, content_sha256):
    library_id = manifest.get("libraryId")
    version = manifest.get("releaseVersion")
    format_version = manifest.get("formatVersion")
    unknown = manifest.keys() - MANIFEST_FIELDS
    if unknown:
        raise invalid(f"清单包含未知字段：{', '.join(sorted(unknown))}。")
    if (type(format_version) is not int or format_version != FORMAT_VERSION
            or not valid_package_id(library_id)
            or not safe_version(version)
            or not localized(manifest.get("name"))):
        raise invalid("清单的格式版本、完整包 ID、发行版本或名称无效。")
    author_name = manifest.get("authorName")
    if author_name is not None and not localized(author_name):
        raise invalid("整理者名称无效。")
    dependencies = dependencies_from(manifest)
    identity = read_identity(manifest, dependencies)
    return {
        "formatVersion": format_version,
        "libraryId": library_id,
        "name": manifest["name"],
        "authorId": library_id.split("/", 1)[0],
        "authorName": author_name,
        "releaseVersion": version,
        "problemCount": len(manifest.get("problems", [])),
        "dependencies": dependencies,
        "sizeBytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "contentSha256": content_sha256,
        **identity,
    }
