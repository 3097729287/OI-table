from collections import defaultdict

from .errors import ApiError


def walk(catalog, roots, check_dependency):
    """Iterative DFS. A library is appended only after its prerequisites."""
    complete = set()
    order = []
    for root in roots:
        if root in complete:
            continue
        active = {root: 0}
        stack = [(root, iter(catalog[root]["dependencies"]))]
        while stack:
            current, children = stack[-1]
            dependency = next(children, None)
            if dependency is None:
                order.append(current)
                complete.add(current)
                del active[current]
                stack.pop()
                continue
            required = dependency["libraryId"]
            check_dependency(current, dependency, catalog.get(required))
            if required in active:
                cycle = [library_id for library_id, _ in stack[active[required]:]] + [required]
                raise ApiError(409, "dependency_cycle", "题库依赖形成了循环。", cycle=cycle)
            if required in catalog and required not in complete:
                active[required] = len(stack)
                stack.append((required, iter(catalog[required]["dependencies"])))
    return order


def validate_graph(catalog, roots):
    walk(catalog, roots, lambda *_: None)


def downloadable_catalog(catalog):
    available = {}
    for library_id in walk(catalog, catalog, lambda *_: None):
        library = catalog[library_id]
        if library["enabled"] and all(
            dependency["libraryId"] in available
            and available[dependency["libraryId"]]["releaseVersion"] >= dependency["minReleaseVersion"]
            for dependency in library["dependencies"]
        ):
            available[library_id] = library
    return available


def install_plan(catalog, library_ids):
    missing = []

    def check(required_by, dependency, available):
        version = available["releaseVersion"] if available is not None else None
        if available is None:
            reason = "missing"
        elif not available["enabled"]:
            reason = "paused"
        elif version < dependency["minReleaseVersion"]:
            reason = "outdated"
        else:
            return
        missing.append({
            **dependency,
            "requiredBy": required_by,
            "availableReleaseVersion": version,
            "reason": reason,
        })

    order = walk(catalog, library_ids, check)
    if any(not catalog[library_id]["enabled"] for library_id in library_ids):
        message = "所选题包已暂停下载。"
    elif any(item["reason"] == "paused" for item in missing):
        message = "有前置题包已暂停下载。"
    elif missing:
        message = "缺少前置题库，或现有前置题库版本过低。"
    else:
        message = None
    return {
        "ready": message is None,
        "message": message or "可按顺序下载并安装。",
        "missingPrerequisites": missing,
        "installationOrder": [] if message else [catalog[item] for item in order],
    }


def dependents(catalog, *library_ids):
    reverse = defaultdict(list)
    for metadata in catalog.values():
        for dependency in metadata["dependencies"]:
            reverse[dependency["libraryId"]].append(metadata["libraryId"])
    affected = set(library_ids)
    pending = list(library_ids)
    while pending:
        for dependent in reverse[pending.pop()]:
            if dependent not in affected:
                affected.add(dependent)
                pending.append(dependent)
    return sorted(affected.difference(library_ids))
