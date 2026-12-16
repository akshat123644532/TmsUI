const BASE = import.meta.env.VITE_API_URL || "";

export const DEMO_TOKEN = "demo-session";

const KEYS = {
  token: "tms_token",
  refresh: "tms_refresh",
  user: "tms_user",
  company: "tms_company",
};

let refreshPromise = null;

export function getToken() {
  return localStorage.getItem(KEYS.token);
}

export function getRefreshToken() {
  return localStorage.getItem(KEYS.refresh);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.user) || "null");
  } catch {
    return null;
  }
}

export function setSession({ token, refresh_token, user } = {}) {
  if (token) localStorage.setItem(KEYS.token, token);
  if (refresh_token) localStorage.setItem(KEYS.refresh, refresh_token);
  if (user) localStorage.setItem(KEYS.user, JSON.stringify(user));
}

export function getActiveCompany() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.company) || "null");
  } catch {
    return null;
  }
}

export function setActiveCompany(company) {
  if (!company?.id) {
    localStorage.removeItem(KEYS.company);
    return null;
  }

  const next = {
    id: company.id,
    name: company.name || `Company #${company.id}`,
  };
  localStorage.setItem(KEYS.company, JSON.stringify(next));
  return next;
}

export function clearSession() {
  localStorage.removeItem(KEYS.token);
  localStorage.removeItem(KEYS.refresh);
  localStorage.removeItem(KEYS.user);
  localStorage.removeItem(KEYS.company);
}

async function refreshSession() {
  const refresh_token = getRefreshToken();

  if (!refresh_token) {
    throw new Error("Session expired");
  }

  const res = await fetch(`${BASE}/api/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token }),
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data.success) {
    clearSession();
    throw new Error(data.message || "Session expired");
  }

  setSession(data);
  return data.token;
}

export async function api(path, { method = "GET", body, auth = true, retry = true, formData } = {}) {
  const headers = {};

  if (body !== undefined && !formData) {
    headers["Content-Type"] = "application/json";
  }

  if (auth && getToken()) {
    headers.Authorization = `Bearer ${getToken()}`;
  }

  const activeCompany = getActiveCompany();
  if (auth && activeCompany?.id) {
    headers["X-Company-Id"] = String(activeCompany.id);
  }

  let res;

  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: formData
        ? formData
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
    });
  } catch {
    const target = BASE || "https://tms-t8ln.onrender.com";
    throw new Error(`Unable to reach the TMS API at ${target}. The Render service may be waking up — retry in 30s.`);
  }

  const data = await res.json().catch(() => null);

  if (res.status === 401 && auth && retry && getToken() !== DEMO_TOKEN) {
    try {
      if (!refreshPromise) {
        refreshPromise = refreshSession().finally(() => {
          refreshPromise = null;
        });
      }

      await refreshPromise;
      return api(path, { method, body, auth, retry: false, formData });
    } catch (error) {
      clearSession();

      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }

      throw error;
    }
  }

  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || `Request failed (${res.status})`);
  }

  return data || {};
}

/** Open an authenticated `/api/files/...` (or absolute) document URL. */
export async function openApiFile(url) {
  if (!url) throw new Error("No file URL");
  if (/^https?:\/\//i.test(url) && !url.includes("/api/files/")) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }

  const path = url.startsWith("http") ? new URL(url).pathname + new URL(url).search : url;
  const request = async () => {
    const headers = {};
    if (getToken()) headers.Authorization = `Bearer ${getToken()}`;
    const activeCompany = getActiveCompany();
    if (activeCompany?.id) headers["X-Company-Id"] = String(activeCompany.id);
    try {
      return await fetch(`${BASE}${path}`, { headers });
    } catch {
      const target = BASE || "https://tms-t8ln.onrender.com";
      throw new Error(`Unable to reach the TMS API at ${target}. The Render service may be waking up — retry in 30s.`);
    }
  };

  let res = await request();
  if (res.status === 401 && getToken() && getToken() !== DEMO_TOKEN) {
    try {
      if (!refreshPromise) {
        refreshPromise = refreshSession().finally(() => {
          refreshPromise = null;
        });
      }
      await refreshPromise;
      res = await request();
    } catch (error) {
      clearSession();
      if (!window.location.pathname.startsWith("/login")) window.location.assign("/login");
      throw error;
    }
  }
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || contentType.toLowerCase().includes("json")) {
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || `Request failed (${res.status})`);
    }
    const fileUrl = data?.file_url || data?.url || data?.pdf_url
      || data?.data?.file_url || data?.data?.url || data?.data?.pdf_url;
    if (fileUrl) return openApiFile(fileUrl);
    throw new Error(data?.message || "The API did not return a document file");
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  window.open(objectUrl, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

/** Pick first array found on an API payload (camelCase / snake_case / rows). */
export function pickList(data, ...keys) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key];
  }
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.rows)) return data.rows;
  return [];
}

function listKeyVariants(listKey) {
  if (!listKey) return [];
  const snake = String(listKey).replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
  return [...new Set([listKey, snake])];
}

export async function fetchAll(path, listKey, maxPages = 10) {
  const rows = [];
  let total = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const joiner = path.includes("?") ? "&" : "?";
    const data = await api(`${path}${joiner}page=${page}&limit=100`);
    const chunk = pickList(data, ...listKeyVariants(listKey));
    total = Number(data.pagination?.total ?? data.total ?? rows.length + chunk.length);
    rows.push(...chunk);

    if (chunk.length === 0 || rows.length >= total) {
      break;
    }
  }

  return { rows, total: total || rows.length };
}

export async function pingApi() {
  const res = await fetch(`${BASE}/api`);

  if (!res.ok) {
    throw new Error("API offline");
  }

  return res.json();
}

export function updateCompany(id, body) {
  return api(`/api/companies/${id}`, { method: "PUT", body });
}

export function deactivateCompany(id) {
  return api(`/api/companies/${id}`, { method: "DELETE" });
}

/** Field: documents expiring within `days` (includes already expired). */
export function mobileExpiringDocuments(days = 30) {
  return api(`/api/mobile/documents/expiring?days=${encodeURIComponent(days)}`);
}
