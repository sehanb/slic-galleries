/* The one way the React app talks to the .NET API. Relative URLs only (/api/...): the Vite proxy forwards them in
   development, and in production the API serves the app itself. Errors come back as { error } with an HTTP status. */

export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

async function request(method, path, { body, form, signal } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    signal,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: form || (body !== undefined ? JSON.stringify(body) : undefined)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`, data && data.code);
  return data;
}

const qs = params => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const s = q.toString();
  return s ? '?' + s : '';
};

export const api = {
  get: (path, params, opts) => request('GET', path + qs(params), opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  put: (path, body, opts) => request('PUT', path, { ...opts, body }),
  del: (path, opts) => request('DELETE', path, opts),
  upload: (path, form, opts) => request('POST', path, { ...opts, form })
};

/** Photographs are always delivered by the API (/media/...), which checks who may see them. */
export const isAbort = e => e && e.name === 'AbortError';
