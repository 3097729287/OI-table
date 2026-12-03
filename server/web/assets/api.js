const collection = "/api/libraries";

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

function libraryUrl(libraryId) {
  return `${collection}/${encodeURIComponent(libraryId)}`;
}

export async function listLibraries(signal) {
  return (await request(collection, { signal })).json();
}

export async function installPlan(libraryId, signal) {
  return (await request(`${libraryUrl(libraryId)}/plan`, { signal })).json();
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
