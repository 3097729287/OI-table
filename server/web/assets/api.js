const collection = "/api/libraries";
const adminCollection = "/api/admin/libraries";

export class RequestError extends Error {
  constructor(status, body) {
    super(body.message || `请求失败（HTTP ${status}）。`);
    this.status = status;
    this.body = body;
  }
}

async function request(url, options) {
  let response;
  try {
    response = await fetch(url, { cache: "no-store", ...options });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("无法连接题库服务，请检查服务状态后重试。", { cause: error });
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new RequestError(response.status, body);
  }
  return response;
}

function libraryUrl(libraryId, base = collection) {
  return `${base}/${encodeURIComponent(libraryId.replace("/", "~"))}`;
}

export async function listAdminLibraries(signal) {
  return (await request(adminCollection, { signal })).json();
}

export { listAdminLibraries as listLibraries, adminInstallPlan as installPlan };

export async function adminLibrary(libraryId, signal) {
  return (await request(libraryUrl(libraryId, adminCollection), { signal })).json();
}

export async function adminInstallPlan(libraryId, signal) {
  return (await request(`${libraryUrl(libraryId, adminCollection)}/plan`, { signal })).json();
}

export async function setDownloadEnabled(libraryId, enabled) {
  const response = await request(`${libraryUrl(libraryId, adminCollection)}/availability`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return response.json();
}

export async function login(token) {
  await request("/api/admin/session", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
}

export async function logout() {
  await request("/api/admin/session", { method: "DELETE" });
}

export async function publish(zip) {
  const response = await request(collection, {
    method: "POST",
    headers: { "Content-Type": "application/zip" },
    body: zip,
  });
  return { created: response.status === 201, ...(await response.json()) };
}

export async function deletionPreview(libraryId) {
  const response = await request(`${libraryUrl(libraryId)}/deletion`);
  return { preview: await response.json(), etag: response.headers.get("ETag") };
}

export async function deleteLibrary(libraryId, etag) {
  await request(libraryUrl(libraryId), {
    method: "DELETE",
    headers: { "If-Match": etag },
  });
}

export async function download(library) {
  const query = new URLSearchParams({ sha256: library.sha256 });
  const response = await request(`${libraryUrl(library.libraryId)}/download?${query}`);
  return response.blob();
}
