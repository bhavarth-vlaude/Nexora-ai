// Stand-in for Supabase and every provider, used only by the automated tests.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
const tables = { subscriptions: [{ user_id: '11111111-1111-1111-1111-111111111111', plan: 'free' }] };
const files = new Map();
const user = { id: '11111111-1111-1111-1111-111111111111', email: 'test@example.com', user_metadata: { name: 'Asha' } };
const session = { access_token: 'tok', refresh_token: 'ref', expires_in: 3600, user };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let seq = 0;
let lastAsk = '';

function match(row, q) {
  for (const [k, v] of q) {
    if (['select', 'order', 'limit'].includes(k)) continue;
    const [op, ...rest] = v.split('.'); const val = rest.join('.');
    if (op === 'eq' && String(row[k]) !== val) return false;
    if (op === 'gte' && !(row[k] >= val)) return false;
    if (op === 'ilike' && !String(row[k]).toLowerCase().includes(val.replaceAll('*', '').toLowerCase())) return false;
  }
  return true;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock'); const p = url.pathname;
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks); let body = {}; try { body = JSON.parse(raw); } catch {}
  const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
  const sse = (events) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')); };

  if (p === '/auth/v1/settings') return send(200, { external: { google: true, apple: false, x: false } });
  if (p === '/auth/v1/signup') return send(200, { id: user.id });
  if (p === '/auth/v1/token') return body.password === 'wrongpass' ? send(400, { error_description: 'Invalid login credentials' }) : send(200, session);
  if (p === '/auth/v1/user') return req.headers.authorization === 'Bearer tok' ? send(200, user) : send(401, { msg: 'bad token' });
  if (p.startsWith('/auth/v1/')) return send(200, {});
  if (p.startsWith('/rest/v1/')) {
    const t = p.slice(9); tables[t] ||= [];
    const rows = tables[t].filter((r) => match(r, url.searchParams));
    if (req.method === 'GET') {
      let out = [...rows];
      if (url.searchParams.get('order')?.startsWith('created_at.asc')) out.sort((a, b) => a.seq - b.seq);
      else out.sort((a, b) => b.seq - a.seq);
      return send(200, out.slice(0, Number(url.searchParams.get('limit') || 1000)));
    }
    if (req.method === 'POST') { const row = { id: randomUUID(), created_at: new Date().toISOString(), seq: ++seq, ...body }; tables[t].push(row); return send(201, [row]); }
    if (req.method === 'PATCH') { rows.forEach((r) => Object.assign(r, body)); return send(200, rows); }
    if (req.method === 'DELETE') { tables[t] = tables[t].filter((r) => !rows.includes(r)); return send(204); }
  }
  if (p.startsWith('/storage/v1/object/')) {
    const key = p.split('/media/')[1];
    if (req.method === 'POST') { files.set(key, { raw, type: req.headers['content-type'] }); return send(200, {}); }
    if (req.method === 'DELETE') { files.delete(key); return send(200, {}); }
    const f = files.get(key); if (!f) return send(404, {});
    res.writeHead(200, { 'content-type': f.type }); return res.end(f.raw);
  }
  // Anthropic
  if (p === '/last-ask') return send(200, { lastAsk });
  if (p === '/v1/messages') {
    const sys = body.system || '';
    if (JSON.stringify(body.messages.at(-1)).includes('FAILNOW')) return send(529, { error: { message: 'mock overloaded' } });
    lastAsk = JSON.stringify(body.messages.at(-1));
    let text = '**Claude mock** answer\n\n```js\nconst a = 1; // note\n```\n<img src=x onerror=alert(1)>';
    if (sys.includes('content strategist')) text = JSON.stringify({ hooks: ['h1', 'h2', 'h3', 'h4', 'h5'], bestHook: { text: 'h2', why: 'specific' }, script: 'Mock script body', scenes: [{ time: '0-3s', voiceover: 'v', visual: 'x', onScreenText: 't', editing: 'e', sfx: 's' }], caption: 'cap', title: 'Mock title', hashtags: ['food'] });
    if (sys.includes('trend data')) text = JSON.stringify({ items: [{ i: 0, why: 'mock why', relevance: 'r', opportunity: 'o', angle: 'mock angle' }] });
    if (sys.includes('coding agent')) text = 'Done.\n\n```html path=index.html\n<h1>Built by assistant</h1>\n<script>document.body.append("JS-RAN")</script>\n```';
    return sse([{ type: 'content_block_delta', delta: { type: 'text_delta', text } }]);
  }
  if (p.endsWith(':streamGenerateContent')) return sse([{ candidates: [{ content: { parts: [{ text: 'Gemini mock answer' }] } }] }]);
  if (p === '/v1beta/interactions') {
    const video = body.response_format.type === 'video';
    return send(200, { status: 'completed', steps: [{ type: 'model_output', content: [video ? { type: 'video', mime_type: 'video/mp4', uri: 'https://x/v1beta/files/vid123' } : { type: 'image', mime_type: 'image/png', data: PNG }] }] });
  }
  if (p === '/v1beta/files/vid123') return send(200, { state: 'ACTIVE' });
  if (p === '/v1beta/files/vid123:download') { res.writeHead(200); return res.end(Buffer.from('fake-mp4')); }
  if (p === '/search') return send(200, { results: [{ title: 'Source one', url: 'https://example.com/1', content: 'Fact A', published_date: '2026-12-01' }, { title: 'bad', url: 'javascript:alert(1)', content: 'x' }] });
  if (p === '/videos') return send(200, { items: [{ id: 'abc', snippet: { title: 'YT trend', channelTitle: 'ch', publishedAt: '2026-12-27T00:00:00Z' }, statistics: { viewCount: '12345' } }] });
  if (p === '/trending/rss') { res.writeHead(200); return res.end('<rss><item><title>Trend &amp; topic</title><ht:approx_traffic>2000+</ht:approx_traffic><pubDate>Mon, 28 Dec 2026 10:00:00 GMT</pubDate><ht:news_item_url>https://example.com/n</ht:news_item_url></item></rss>'); }
  send(404, {});
}).listen(Number(process.env.MOCK_PORT || 4100));
