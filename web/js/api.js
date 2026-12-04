const KEY = 'skirell.token';
export const session = {
  get token() { return localStorage.getItem(KEY); },
  set(t) { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); },
  user: null,
};
let onUnauth = () => {};
export const setUnauthHandler = (fn) => (onUnauth = fn);

export class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }

async function req(method, path, body, isForm) {
  const headers = {};
  if (session.token) headers.authorization = `Bearer ${session.token}`;
  if (body && !isForm) headers['content-type'] = 'application/json';
  let r;
  try {
    r = await fetch('/api' + path, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  } catch {
    throw new ApiError('Network error. Check your connection and retry.', 0);
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && session.token) { session.set(null); session.user = null; onUnauth(); }
  if (!r.ok) throw new ApiError(data.error || 'Something went wrong', r.status);
  return data;
}
export const api = {
  get: (p) => req('GET', p),
  post: (p, b) => req('POST', p, b ?? {}),
  put: (p, b) => req('PUT', p, b ?? {}),
  del: (p) => req('DELETE', p),
  upload: (p, form) => req('POST', p, form, true),
};
