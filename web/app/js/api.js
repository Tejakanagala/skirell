const KEY = 'skirell.token';
export const session = {
  get token() { return localStorage.getItem(KEY); },
  set(t) { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); },
  user: null,
};
let onUnauth = () => {};
export const setUnauthHandler = (fn) => (onUnauth = fn);

export class ApiError extends Error { constructor(m, status, data) { super(m); this.status = status; this.data = data || {}; } }

async function req(method, path, body, isForm, extraHeaders) {
  const hdr = extraHeaders || {};
  const headers = { ...hdr };
  if (session.token) headers.authorization = `Bearer ${session.token}`;
  if (body && !isForm) headers['content-type'] = 'application/json';
  if (path.startsWith('/v1/')) { const g = localStorage.getItem('skirell.guest'); if (g) headers['x-guest-token'] = g; } // server-issued guest identity (signed) for usage limits
  let r;
  try {
    r = await fetch('/api' + path, { method, headers, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  } catch {
    throw new ApiError('Network error. Check your connection and retry.', 0);
  }
  const ng = r.headers.get('x-guest-token'); if (ng) localStorage.setItem('skirell.guest', ng);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && session.token) { session.set(null); session.user = null; onUnauth(); }
  if (!r.ok) throw new ApiError(data.error || 'Something went wrong', r.status, data);
  return data;
}
export const api = {
  get: (p) => req('GET', p),
  post: (p, b, h) => req('POST', p, b ?? {}, false, h),
  put: (p, b) => req('PUT', p, b ?? {}),
  del: (p) => req('DELETE', p),
  upload: (p, form) => req('POST', p, form, true),
};
