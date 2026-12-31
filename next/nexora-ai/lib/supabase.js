// Supabase through its REST APIs. Database and storage calls use the signed-in user's
// token, so Row Level Security applies. No service-role key is needed or used.
import { config } from './config.js';
import { HttpError, cookies, setCookie } from './http.js';
import { createHash, randomBytes } from 'node:crypto';

export const configured = () => Boolean(config.supabaseUrl && config.supabaseKey);
const need = () => { if (!configured()) throw new HttpError(503, 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY.'); };

export async function sb(path, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  need();
  const isBuf = Buffer.isBuffer(body);
  const res = await fetch(config.supabaseUrl + path, {
    method,
    headers: {
      apikey: config.supabaseKey,
      ...(token || config.supabaseKey.startsWith('eyJ') ? { authorization: `Bearer ${token || config.supabaseKey}` } : {}),
      ...(body && !isBuf ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? (isBuf ? body : JSON.stringify(body)) : undefined,
  });
  if (raw && res.ok) return res;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = data?.msg || data?.error_description || data?.message || 'Supabase request failed';
    throw new HttpError(res.status >= 500 ? 502 : res.status, msg);
  }
  return data;
}

export const db = (token) => ({
  select: (table, query = '') => sb(`/rest/v1/${table}?${query}`, { token }),
  insert: async (table, row) => (await sb(`/rest/v1/${table}`, { method: 'POST', token, body: row, headers: { prefer: 'return=representation' } }))[0],
  upsert: async (table, row) => (await sb(`/rest/v1/${table}`, { method: 'POST', token, body: row, headers: { prefer: 'return=representation,resolution=merge-duplicates' } }))[0],
  update: async (table, query, row) => (await sb(`/rest/v1/${table}?${query}`, { method: 'PATCH', token, body: row, headers: { prefer: 'return=representation' } }))[0],
  remove: (table, query) => sb(`/rest/v1/${table}?${query}`, { method: 'DELETE', token }),
});

export const storage = {
  upload: (token, path, buf, mime) => sb(`/storage/v1/object/media/${path}`, { method: 'POST', token, body: buf, headers: { 'content-type': mime } }),
  download: (token, path) => sb(`/storage/v1/object/authenticated/media/${path}`, { token, raw: true }),
  remove: (token, path) => sb(`/storage/v1/object/media/${path}`, { method: 'DELETE', token }),
};

// ---- sessions ----
const secure = () => config.appUrl.startsWith('https://');
export function saveSession(res, s) {
  setCookie(res, 'nx_at', s.access_token, s.expires_in || 3600, secure());
  setCookie(res, 'nx_rt', s.refresh_token, 60 * 60 * 24 * 30, secure());
}
export function clearSession(res) {
  setCookie(res, 'nx_at', '', 0, secure());
  setCookie(res, 'nx_rt', '', 0, secure());
}

const refreshing = new Map();
const ttl = (jwt) => { try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).exp - Date.now() / 1000; } catch { return Infinity; } };

export async function getSession(req, res, minTtl = 0) {
  if (!configured()) return null;
  const { nx_at: at, nx_rt: rt } = cookies(req);
  if (at && !(rt && ttl(at) < minTtl)) {
    try { return { token: at, user: await sb('/auth/v1/user', { token: at }) }; }
    catch (err) { if (err.status >= 500) throw err; }
  }
  if (!rt) return null;
  try {
    // Refresh tokens rotate, so parallel requests must share one refresh.
    if (!refreshing.has(rt)) {
      refreshing.set(rt, sb('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: rt } }));
      setTimeout(() => refreshing.delete(rt), 8000).unref();
    }
    const s = await refreshing.get(rt);
    saveSession(res, s);
    return { token: s.access_token, user: s.user };
  } catch (err) {
    if (err.status >= 500) throw err;
    clearSession(res);
    return null;
  }
}

// PKCE for OAuth, email confirmation and password recovery links.
export function pkce(res) {
  const verifier = randomBytes(48).toString('base64url');
  setCookie(res, 'nx_pkce', verifier, 60 * 60 * 24, secure());
  return { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256' };
}
