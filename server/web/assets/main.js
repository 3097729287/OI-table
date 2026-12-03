import * as api from "./api.js";
import {
  catalogRow, element, filterLibraries, libraryName, message, renderDetails, renderImpact, renderPlan,
} from "./views.js";

const $ = id => document.getElementById(id);
const filter = $("filter");
const catalog = $("catalog-list");
const catalogStatus = $("catalog-status");
const details = $("detail-body");
const plan = $("plan");
const notice = $("notice");
const refresh = $("refresh");
const openDelete = $("open-delete");
const toggleDownload = $("toggle-download");

let libraries = [];
let selectedId;
let catalogRequest;
let selectionRequest;

function selectedLibrary() {
  return libraries.find(library => library.libraryId === selectedId);
}

function highlightSelection() {
  for (const row of catalog.children) {
    if (row.dataset.library === selectedId) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

function renderCatalog() {
  const matches = filterLibraries(libraries, filter.value);
  catalog.replaceChildren(...matches.map(library => catalogRow(library, select)));
  highlightSelection();
  $("catalog-count").textContent = `${matches.length} 个`;
  catalogStatus.textContent = libraries.length ? "没有匹配的题库。" : "暂无题库，可以上传第一个 ZIP。";
  catalogStatus.hidden = matches.length > 0;
}

async function select(libraryId) {
  selectedId = libraryId;
  const library = selectedLibrary();
  highlightSelection();
  renderDetails(details, library);
  openDelete.hidden = !library;
  toggleDownload.hidden = !library;
  if (library) toggleDownload.textContent = library.enabled ? "暂停下载" : "恢复下载";
  selectionRequest?.abort();
  plan.replaceChildren();
  if (!library) return;
  const request = new AbortController();
  selectionRequest = request;
  plan.append(element("p", "正在检查前置题库…", "muted"));
  const [detailResult, planResult] = await Promise.allSettled([
    api.adminLibrary(libraryId, request.signal),
    api.adminInstallPlan(libraryId, request.signal),
  ]);
  if (request.signal.aborted) return;
  if (detailResult.status === "fulfilled") renderDetails(details, detailResult.value);
  else details.append(element("p", detailResult.reason.message, "error"));
  if (planResult.status === "fulfilled") renderPlan(plan, planResult.value, saveZip);
  else {
    const retry = element("button", "重试");
    retry.type = "button";
    retry.addEventListener("click", () => select(libraryId));
    plan.replaceChildren(element("p", planResult.reason.message, "error"), retry);
  }
}

async function loadLibraries(preferred) {
  catalogRequest?.abort();
  const request = new AbortController();
  catalogRequest = request;
  refresh.disabled = true;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]);
    const { libraries: result } = await api.listAdminLibraries(signal);
    if (request.signal.aborted) return;
    libraries = result;
    renderCatalog();
    await select(libraries.some(item => item.libraryId === preferred) ? preferred : libraries[0]?.libraryId);
  } catch (error) {
    if (request.signal.aborted) return;
    message(notice, error.message, "error");
    if (!libraries.length) {
      catalogStatus.textContent = "读取失败。";
      catalogStatus.hidden = false;
    }
  } finally {
    if (catalogRequest === request) refresh.disabled = false;
  }
}

async function saveZip(library, button) {
  button.disabled = true;
  try {
    const blob = await api.download(library);
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = `${library.libraryId}-${library.releaseVersion}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    message(notice, `已将 ${link.download} 交给浏览器保存。`, "success");
  } catch (error) {
    message(notice, error.message, "error");
    if (error.status === 409 || error.status === 404) await loadLibraries(selectedId);
  } finally {
    button.disabled = false;
  }
}

const uploadDialog = $("upload-dialog");
const uploadForm = $("upload-form");
const uploadStatus = $("upload-status");
const deleteDialog = $("delete-dialog");
const deleteForm = $("delete-form");
const deleteStatus = $("delete-status");
const impact = $("delete-impact");
const previewButton = $("delete-preview");
const confirmButton = $("delete-confirm");
let deletion;
let deletionEtag;

function configureDialog(dialog, form) {
  dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => {
    if (form.dataset.pending) event.preventDefault();
  });
}

async function inProgress(form, status, label, action) {
  if (form.dataset.pending) return;
  form.dataset.pending = "true";
  for (const control of form.elements) control.disabled = true;
  message(status, label);
  try {
    await action();
    message(status, "");
  } catch (error) {
    if (error.status === 401) window.location.replace("/login");
    else message(status, error.message, "error");
  } finally {
    delete form.dataset.pending;
    for (const control of form.elements) control.disabled = false;
  }
}

function confirmState(etag) {
  deletionEtag = etag;
  previewButton.hidden = Boolean(etag);
  confirmButton.hidden = !etag;
  if (!etag) impact.hidden = true;
}

$("open-upload").addEventListener("click", () => {
  uploadForm.reset();
  message(uploadStatus, "");
  uploadDialog.showModal();
});

uploadForm.addEventListener("submit", event => {
  event.preventDefault();
  const zip = $("package").files[0];
  if (!zip) {
    message(uploadStatus, "请选择 ZIP。", "error");
    return;
  }
  void inProgress(uploadForm, uploadStatus, "正在校验并保存题包…", async () => {
    const { created, library, libraries = [library] } = await api.publish(zip);
    uploadDialog.close();
    filter.value = "";
    const description = library ? `${libraryName(library)} v${library.releaseVersion}` : `${libraries.length} 个题包`;
    message(notice, `${created ? "已发布" : "已保存"} ${description}。`, "success");
    await loadLibraries(libraries[0].libraryId);
  });
});

openDelete.addEventListener("click", () => {
  deletion = selectedLibrary();
  if (!deletion) return;
  $("delete-target").textContent = `${libraryName(deletion)} · v${deletion.releaseVersion}`;
  confirmState(null);
  message(deleteStatus, "");
  deleteDialog.showModal();
});

toggleDownload.addEventListener("click", async () => {
  const library = selectedLibrary();
  if (!library) return;
  toggleDownload.disabled = true;
  try {
    const updated = await api.setDownloadEnabled(library.libraryId, !library.enabled);
    const status = !updated.enabled ? "已暂停下载" : updated.available ? "已恢复下载" : "已开启下载，等待前置题包可用";
    message(notice, `${libraryName(updated)}${status}。`, "success");
    await loadLibraries(selectedId);
  } catch (error) {
    if (error.status === 401) window.location.replace("/login");
    else message(notice, error.message, "error");
  } finally {
    toggleDownload.disabled = false;
  }
});

deleteForm.addEventListener("submit", event => {
  event.preventDefault();
  if (deletionEtag) return;
  void inProgress(deleteForm, deleteStatus, "正在检查依赖关系…", async () => {
    const { preview, etag } = await api.deletionPreview(deletion.libraryId);
    renderImpact(impact, preview);
    confirmState(etag);
  });
});

confirmButton.addEventListener("click", () => {
  if (!deletionEtag) return;
  void inProgress(deleteForm, deleteStatus, "正在删除题库…", async () => {
    try {
      await api.deleteLibrary(deletion.libraryId, deletionEtag);
    } catch (error) {
      confirmState(null);
      throw error;
    }
    deleteDialog.close();
    message(notice, `已永久删除 ${libraryName(deletion)} 的云端题包和元数据。`, "success");
    await loadLibraries();
  });
});

$("logout").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await api.logout();
    window.location.replace("/login");
  } catch (error) {
    message(notice, error.message, "error");
    button.disabled = false;
  }
});
window.addEventListener("pageshow", event => {
  if (event.persisted) window.location.reload();
});
configureDialog(uploadDialog, uploadForm);
configureDialog(deleteDialog, deleteForm);
filter.addEventListener("input", renderCatalog);
refresh.addEventListener("click", () => {
  message(notice, "");
  void loadLibraries(selectedId);
});
renderDetails(details, null);
void loadLibraries();
