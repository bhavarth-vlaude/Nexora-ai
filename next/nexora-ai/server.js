import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './lib/config.js';
import { HttpError, json } from './lib/http.js';
import { api } from './lib/api.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

// User-written project code runs in its own opaque-origin sandbox with no network access.
const PREVIEW = `<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;color:#555">Preview<script>
addEventListener('message',e=>{if(e.source===parent&&typeof e.data==='string'){document.open();document.write(e.data);document.close()}},{once:true});
parent.postMessage('preview-ready','*')</script>`;

export const server = http.createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  try {
    const url = new URL(req.url, config.appUrl);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    if (url.pathname === '/preview-frame') {
      res.writeHead(200, { 'content-type': types['.html'], 'content-security-policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; frame-ancestors 'self'" });
      return res.end(PREVIEW);
    }
    let file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + sep) || !extname(file)) file = join(root, 'index.html'); // SPA routes
    const body = await readFile(file).catch(() => { throw new HttpError(404, 'Not found'); });
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'content-security-policy': CSP, 'cache-control': 'no-cache' });
    res.end(body);
  } catch (err) {
    const status = err.status || (err instanceof URIError ? 400 : 500);
    if (status === 500) console.error(err);
    if (res.headersSent) return res.end();
    json(res, status, { error: status === 500 ? 'Something went wrong on the server.' : err.message });
  }
});

server.listen(config.port, () => console.log(`NEXORA AI running at ${config.appUrl}`));
