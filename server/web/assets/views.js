export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function message(node, text, kind = "muted") {
  node.textContent = text;
  node.className = `message ${kind}`;
  node.hidden = !text;
}

function localizedName(names, fallback) {
  return names?.zhCN || names?.en || fallback;
}

export function libraryName(library) {
  return localizedName(library.name, library.libraryId);
}

function authorName(library) {
  return localizedName(library.authorName, library.authorId);
}

function downloadStatus(library) {
  if (!library.enabled) return "已暂停下载";
  return library.available ? "可下载" : "等待前置题包";
}

const kindLabels = {
  "problem-library": "题目包",
  "archive-library": "归档基础包",
  "tag-library": "标签基础包",
};

function libraryKind(library) {
  return kindLabels[library.kind] ?? library.kind;
}

export function filterLibraries(libraries, search) {
  const term = search.trim().toLowerCase();
  return libraries.filter(library => [
    library.libraryId, library.authorId, libraryKind(library),
    ...Object.values(library.name), ...Object.values(library.authorName ?? {}),
  ].some(value => value.toLowerCase().includes(term)));
}

export function catalogRow(library, onSelect) {
  const button = element("button", undefined, "catalog__item");
  button.type = "button";
  button.dataset.library = library.libraryId;
  button.append(
    element("span", libraryName(library), "catalog__name"),
    element("small", `v${library.releaseVersion} · ${downloadStatus(library)}`),
    element("small", `${libraryKind(library)} · ${library.libraryId}`, "catalog__id"),
  );
  button.addEventListener("click", () => onSelect(library.libraryId));
  return button;
}

function list(items, ordered = false) {
  const result = element(ordered ? "ol" : "ul");
  for (const item of items) result.append(element("li", item));
  return result;
}

function addField(fields, label, value) {
  const description = element("dd");
  if (typeof value === "string") description.textContent = value;
  else description.append(value);
  fields.append(element("dt", label), description);
}

function nodeTree(nodes) {
  const roots = element("ul");
  const items = new Map(nodes.map(node => [node.id, element("li", localizedName(node.name, node.id))]));
  const childLists = new Map();
  for (const node of [...nodes].sort((a, b) =>
    (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id))) {
    if (!items.has(node.parentId)) {
      roots.append(items.get(node.id));
      continue;
    }
    if (!childLists.has(node.parentId)) {
      const children = element("ul");
      items.get(node.parentId).append(children);
      childLists.set(node.parentId, children);
    }
    childLists.get(node.parentId).append(items.get(node.id));
  }
  return roots;
}

function mountedList(nodes) {
  return list(nodes.map(node => {
    const name = localizedName(node.name, node.nodeId);
    const source = `${node.packageId}:${node.nodeId}`;
    return `${name}（${source}${node.name ? "" : "，等待目标包"}）`;
  }));
}

function addTaxonomy(fields, library) {
  if (!library.taxonomy) return;
  const { archives, tags, mountedArchives, mountedTags } = library.taxonomy;
  if (archives.length) addField(fields, "本包归档", nodeTree(archives));
  if (tags.length) addField(fields, "本包标签", nodeTree(tags));
  if (mountedArchives.length) addField(fields, "挂载归档", mountedList(mountedArchives));
  if (mountedTags.length) addField(fields, "挂载标签", mountedList(mountedTags));
  if (!archives.length && !tags.length && !mountedArchives.length && !mountedTags.length) {
    addField(fields, "归档与标签", "暂无声明");
  }
}

export function renderDetails(node, library) {
  if (!library) {
    node.replaceChildren(element("p", "选择一个题库查看发行信息与下载计划。", "muted"));
    return;
  }
  const title = element("div", undefined, "library-summary");
  title.append(element("h3", libraryName(library)), element("code", library.libraryId, "muted"));
  const fields = element("dl", undefined, "fields");
  addField(fields, "题包类型", libraryKind(library));
  addField(fields, "发行版本", `v${library.releaseVersion}`);
  addField(fields, "下载状态", downloadStatus(library));
  addField(fields, "整理者", authorName(library));
  if (library.kind === "problem-library") addField(fields, "题目数量", `${library.problemCount} 道`);
  addField(fields, "ZIP 大小", `${new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format(library.sizeBytes / 1024)} KiB`);
  const dependencies = library.dependencies.map(item => `${item.libraryId} ≥ v${item.minReleaseVersion}`);
  addField(fields, "直接依赖", dependencies.length ? list(dependencies) : "无");
  addTaxonomy(fields, library);
  node.replaceChildren(title, fields);
}

export function renderPlan(node, plan, onDownload) {
  node.replaceChildren(element("h3", "下载计划"));
  if (!plan.ready) {
    const details = plan.missingPrerequisites.map(item => {
      const status = item.reason === "missing" ? "尚未发布"
        : item.reason === "paused" ? "已暂停下载" : `当前为 v${item.availableReleaseVersion}`;
      return `${item.requiredBy} 需要 ${item.libraryId} ≥ v${item.minReleaseVersion}，${status}`;
    });
    node.append(element("p", plan.message, "warning"));
    if (details.length) node.append(list(details));
    return;
  }
  const packages = list([], true);
  for (const library of plan.installationOrder) {
    const row = element("li", undefined, "plan__row");
    const button = element("button", "下载 ZIP");
    button.type = "button";
    const name = libraryName(library);
    const label = name === library.libraryId ? name : `${name}（${library.libraryId}）`;
    button.setAttribute("aria-label", `下载 ${label} v${library.releaseVersion}`);
    button.addEventListener("click", () => onDownload(library, button));
    row.append(element("span", `${label} · v${library.releaseVersion}`), button);
    packages.append(row);
  }
  node.append(element("p", "按以下顺序下载 ZIP，并在桌面应用的题库管理中依次导入。", "muted"), packages);
}

export function renderImpact(node, preview) {
  node.replaceChildren(element("p", preview.message, "warning"));
  if (preview.affectedLibraries.length) {
    node.append(element("p", "受影响的题库"), list(preview.affectedLibraries));
  } else {
    node.append(element("p", "没有其他题库依赖此库。", "muted"));
  }
  node.hidden = false;
}
