export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

export async function readJson(req, limit = 15 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Upload is too large (15 MB maximum).');
    chunks.push(c);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* fall through */ }
  throw new HttpError(400, 'Invalid JSON body.');
}

export function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export function setCookie(res, name, value, maxAge, secure) {
  const prev = res.getHeader('set-cookie') || [];
  res.setHeader('set-cookie', [...prev, `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`]);
}

const buckets = new Map();
export function rateLimit(key, max, windowMs = 60_000) {
  const now = Date.now();
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || b.reset < now) buckets.set(key, (b = { n: 0, reset: now + windowMs }));
  if (++b.n > max) throw new HttpError(429, 'Too many requests. Please wait a minute.');
}

export function str(v, name, max, min = 1) {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new HttpError(400, `Invalid ${name}.`);
  return v.trim();
}
export const uuid = (v) => {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v || '')) throw new HttpError(400, 'Invalid id.');
  return v;
};

// Accept only known file types, checked by content rather than by the declared name.
export function checkFile(f) {
  if (!f || typeof f.data !== 'string' || typeof f.name !== 'string') throw new HttpError(400, 'Invalid file.');
  const buf = Buffer.from(f.data, 'base64');
  if (!buf.length || buf.length > 8 * 1024 * 1024) throw new HttpError(400, 'Files must be under 8 MB.');
  const hex = buf.subarray(0, 12).toString('hex');
  const mime = hex.startsWith('89504e47') ? 'image/png'
    : hex.startsWith('ffd8ff') ? 'image/jpeg'
    : hex.startsWith('47494638') ? 'image/gif'
    : hex.startsWith('52494646') && hex.slice(16) === '57454250' ? 'image/webp'
    : hex.startsWith('25504446') ? 'application/pdf'
    : !buf.includes(0) ? 'text/plain' : null;
  if (!mime) throw new HttpError(400, 'Unsupported file type. Use PNG, JPG, WEBP, GIF, PDF or text.');
  return { name: f.name.slice(0, 120), mime, data: f.data, buf };
}
