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


def install_plan(catalog, library_id):
    missing = []

    def check(required_by, dependency, available):
        version = available["releaseVersion"] if available is not None else None
        if version is None or version < dependency["minReleaseVersion"]:
            missing.append({
                **dependency,
                "requiredBy": required_by,
                "availableReleaseVersion": version,
                "reason": "missing" if version is None else "outdated",
            })

    order = walk(catalog, [library_id], check)
    return {
        "ready": not missing,
        "message": "可按顺序下载并安装。" if not missing else "缺少前置题库，或现有前置题库版本过低。",
        "missingPrerequisites": missing,
        "installationOrder": [] if missing else [catalog[item] for item in order],
    }


def dependents(catalog, library_id):
    reverse = defaultdict(list)
    for metadata in catalog.values():
        for dependency in metadata["dependencies"]:
            reverse[dependency["libraryId"]].append(metadata["libraryId"])
    affected = {library_id}
    pending = [library_id]
    while pending:
        for dependent in reverse[pending.pop()]:
            if dependent not in affected:
                affected.add(dependent)
                pending.append(dependent)
    return sorted(affected - {library_id})
