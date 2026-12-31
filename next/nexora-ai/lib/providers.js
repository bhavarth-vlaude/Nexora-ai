// Provider layer. To add a model: add one entry to `llms` with stream({system, messages, signal}).
// messages: [{ role: 'user'|'assistant', content: string, files?: [{name,mime,data}] }]
import { config } from './config.js';
import { HttpError } from './http.js';

async function call(label, url, init) {
  let res;
  try { res = await fetch(url, { ...init, signal: init.signal || AbortSignal.timeout(120_000) }); }
  catch { throw new HttpError(502, `${label}: network request failed.`); }
  if (!res.ok) {
    const t = await res.text();
    let msg = t;
    try { const j = JSON.parse(t); msg = j.error?.message || j.detail?.error || j.message || t; } catch { /* plain text */ }
    throw new HttpError(res.status === 429 ? 429 : 502, `${label} (${res.status}): ${String(msg).slice(0, 300)}`);
  }
  return res;
}

async function* sse(res) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) {
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      try { yield JSON.parse(d); } catch { /* ignore keep-alives */ }
    }
  }
}

const textOf = (f) => `\n\n--- File: ${f.name} ---\n${Buffer.from(f.data, 'base64').toString('utf8').slice(0, 60_000)}`;
const post = (headers, body, signal) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });

export const llms = {
  claude: {
    label: 'Claude', env: 'ANTHROPIC_API_KEY', ready: () => Boolean(config.anthropic.key), model: () => config.anthropic.model,
    async *stream({ system, messages, signal }) {
      const c = config.anthropic;
      const body = {
        model: c.model, max_tokens: 8000, stream: true, system,
        messages: messages.map((m) => ({
          role: m.role,
          content: !m.files?.length ? m.content : [
            ...m.files.map((f) => f.mime.startsWith('image/') ? { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }
              : f.mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: f.mime, data: f.data } }
              : { type: 'text', text: textOf(f) }),
            { type: 'text', text: m.content },
          ],
        })),
      };
      const res = await call('Claude', `${c.base}/v1/messages`, post({ 'x-api-key': c.key, 'anthropic-version': '2023-06-01' }, body, signal));
      for await (const ev of sse(res)) {
        if (ev.type === 'error') throw new HttpError(502, `Claude: ${ev.error?.message || 'stream error'}`);
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') yield ev.delta.text;
      }
    },
  },
  gemini: {
    label: 'Gemini', env: 'GEMINI_API_KEY', ready: () => Boolean(config.gemini.key), model: () => config.gemini.model,
    async *stream({ system, messages, signal }) {
      const g = config.gemini;
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }, ...(m.files || []).map((f) => f.mime === 'text/plain' ? { text: textOf(f) } : { inlineData: { mimeType: f.mime, data: f.data } })],
        })),
      };
      const res = await call('Gemini', `${g.base}/v1beta/models/${encodeURIComponent(g.model)}:streamGenerateContent?alt=sse`, post({ 'x-goog-api-key': g.key }, body, signal));
      for await (const ev of sse(res)) {
        const t = (ev.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
        if (t) yield t;
      }
    },
  },
  compat: {
    label: config.compat.label, env: 'COMPAT_BASE_URL, COMPAT_API_KEY, COMPAT_MODEL',
    ready: () => Boolean(config.compat.key && config.compat.base && config.compat.model), model: () => config.compat.model,
    async *stream({ system, messages, signal }) {
      const c = config.compat;
      const body = {
        model: c.model, stream: true,
        messages: [{ role: 'system', content: system }, ...messages.map((m) => ({
          role: m.role,
          content: !m.files?.length ? m.content : [
            { type: 'text', text: m.content + m.files.filter((f) => f.mime === 'text/plain').map(textOf).join('') },
            ...m.files.filter((f) => f.mime.startsWith('image/')).map((f) => ({ type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data}` } })),
          ],
        }))],
      };
      const res = await call(c.label, `${c.base}/chat/completions`, post({ authorization: `Bearer ${c.key}` }, body, signal));
      for await (const ev of sse(res)) if (ev.choices?.[0]?.delta?.content) yield ev.choices[0].delta.content;
    },
  },
};

export function pickLlm(id) {
  if (id && id !== 'auto') {
    const p = Object.hasOwn(llms, id) ? llms[id] : null;
    if (!p) throw new HttpError(400, 'Unknown model.');
    if (!p.ready()) throw new HttpError(503, `${p.label} is not connected. Add ${p.env}.`);
    return [id, p];
  }
  const found = Object.entries(llms).find(([, p]) => p.ready());
  if (!found) throw new HttpError(503, 'No AI model is connected. Add ANTHROPIC_API_KEY or GEMINI_API_KEY.');
  return found;
}

export async function complete(id, system, prompt, files) {
  const [, p] = pickLlm(id);
  let out = '';
  for await (const t of p.stream({ system, messages: [{ role: 'user', content: prompt, files }], signal: AbortSignal.timeout(240_000) })) out += t;
  if (!out) throw new HttpError(502, `${p.label} returned an empty response.`);
  return out;
}

export function parseJson(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  try { return JSON.parse(text.slice(a, b + 1)); }
  catch { throw new HttpError(502, 'The model returned a malformed answer. Please try again.'); }
}

// ---- image and video (Gemini Interactions API) ----
function findMedia(node, type) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === type && (node.data || node.uri)) return node;
  let found = null;
  for (const v of Object.values(node)) found = findMedia(v, type) || found; // keep the last one
  return found;
}

async function interact(label, model, prompt, images, format, timeout) {
  const g = config.gemini;
  if (!g.key) throw new HttpError(503, `${label} is not connected. Add GEMINI_API_KEY.`);
  const input = [{ type: 'text', text: prompt }, ...images.map((f) => ({ type: 'image', mime_type: f.mime, data: f.data }))];
  const res = await call(label, `${g.base}/v1beta/interactions`, post({ 'x-goog-api-key': g.key }, { model, input, response_format: format }, AbortSignal.timeout(timeout)));
  const out = await res.json();
  const media = findMedia(out.steps || out, format.type);
  if (!media) throw new HttpError(502, `${label} returned no ${format.type}. The prompt may have been declined.`);
  if (media.data) return { buf: Buffer.from(media.data, 'base64'), mime: media.mime_type || (format.type === 'image' ? 'image/png' : 'video/mp4') };
  return { buf: await downloadFile(media.uri), mime: media.mime_type || 'video/mp4' };
}

async function downloadFile(uri) {
  const g = config.gemini;
  const id = String(uri).match(/files\/([\w-]+)/)?.[1]; // rebuild the URL so the key is only sent to the Gemini host
  if (!id) throw new HttpError(502, 'Video download link was not recognised.');
  const headers = { 'x-goog-api-key': g.key };
  for (let i = 0; i < 60; i++) {
    const meta = await (await call('Gemini files', `${g.base}/v1beta/files/${id}`, { headers })).json();
    if (meta.state === 'FAILED') break;
    if (meta.state === 'ACTIVE') {
      const r = await call('Gemini files', `${g.base}/v1beta/files/${id}:download?alt=media`, { headers });
      return Buffer.from(await r.arrayBuffer());
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new HttpError(502, 'Video processing failed or timed out.');
}

export const media = {
  image: {
    label: 'Image generation', env: 'GEMINI_API_KEY', ready: () => Boolean(config.gemini.key),
    aspects: ['1:1', '16:9', '9:16', '4:3', '3:4'], sizes: ['1K', '2K', '4K'],
    run: ({ prompt, images, aspect, size }) => interact('Image generation', config.gemini.imageModel, prompt, images, { type: 'image', aspect_ratio: aspect, image_size: size }, 240_000),
  },
  video: {
    label: 'Video generation', env: 'GEMINI_API_KEY', ready: () => Boolean(config.gemini.key),
    aspects: ['16:9', '9:16'], sizes: ['720p', '1080p', '360p'],
    run: ({ prompt, images, aspect, size }) => interact('Video generation', config.gemini.videoModel, prompt, images, { type: 'video', aspect_ratio: aspect, resolution: size, delivery: 'uri' }, 600_000),
  },
};

// ---- search and trends ----
export async function webSearch(query, { news = false, range } = {}) {
  const t = config.tavily;
  if (!t.key) throw new HttpError(503, 'Web search is not connected. Add TAVILY_API_KEY.');
  const res = await call('Tavily', `${t.base}/search`, post({ authorization: `Bearer ${t.key}` }, {
    query, max_results: 8, search_depth: 'basic', ...(news ? { topic: 'news' } : {}), ...(range ? { time_range: range } : {}),
  }));
  return ((await res.json()).results || []).filter((r) => /^https?:\/\//.test(r.url))
    .map((r) => ({ title: r.title, url: r.url, snippet: String(r.content || '').slice(0, 900), date: r.published_date || null }));
}

const unxml = (s = '') => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
const tag = (x, n) => unxml(x.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1]);

export function parseTrendsRss(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, x]) => ({
    source: 'Google Trends', title: tag(x, 'title'), indicator: tag(x, 'ht:approx_traffic') ? `${tag(x, 'ht:approx_traffic')} searches` : null,
    date: tag(x, 'pubDate') || null, url: tag(x, 'ht:news_item_url') || null, context: tag(x, 'ht:news_item_title'),
  })).filter((i) => i.title);
}

export const CATEGORIES = ['All', 'Food', 'Fitness', 'Technology', 'AI', 'Entertainment', 'Movies', 'Lifestyle', 'Education', 'Business', 'Gaming'];
const DAYS = { day: 1, week: 7, month: 30 };

async function youtube(region, category, fresh) {
  const y = config.youtube;
  if (!y.key) throw new HttpError(503, 'YouTube is not connected. Add YOUTUBE_API_KEY.');
  const get = async (path, params) => (await call('YouTube', `${y.base}/${path}?${new URLSearchParams(params)}`, { headers: { 'x-goog-api-key': y.key } })).json();
  let items;
  if (category === 'All') {
    items = (await get('videos', { part: 'snippet,statistics', chart: 'mostPopular', regionCode: region, maxResults: '12' })).items || [];
  } else {
    const found = await get('search', { part: 'id', type: 'video', q: category, order: 'viewCount', regionCode: region, maxResults: '12', publishedAfter: new Date(Date.now() - DAYS[fresh] * 864e5).toISOString() });
    const ids = (found.items || []).map((i) => i.id.videoId).filter(Boolean);
    items = ids.length ? (await get('videos', { part: 'snippet,statistics', id: ids.join(',') })).items || [] : [];
  }
  return items.map((v) => ({
    source: 'YouTube', title: v.snippet.title, date: v.snippet.publishedAt, url: `https://www.youtube.com/watch?v=${v.id}`,
    indicator: v.statistics?.viewCount ? `${Number(v.statistics.viewCount).toLocaleString('en-IN')} views` : null, context: v.snippet.channelTitle,
  }));
}

export async function trends({ region, category, fresh }) {
  const jobs = {
    'YouTube': () => youtube(region, category, fresh),
    'News': async () => (await webSearch(`trending ${category === 'All' ? '' : category} news ${new Intl.DisplayNames(['en'], { type: 'region' }).of(region)}`, { news: true, range: fresh }))
      .map((r) => ({ source: 'News', title: r.title, url: r.url, date: r.date, indicator: null, context: r.snippet.slice(0, 200) })),
  };
  // The Google Trends feed has no category filter, so it is only shown under "All".
  if (category === 'All') jobs['Google Trends'] = async () => parseTrendsRss(await (await call('Google Trends', `${config.trendsBase}/trending/rss?geo=${region}`, {})).text()).slice(0, 12);
  const names = Object.keys(jobs);
  const settled = await Promise.allSettled(names.map((n) => jobs[n]()));
  return {
    items: settled.flatMap((s) => s.value || []),
    sources: names.map((name, i) => ({ name, ok: settled[i].status === 'fulfilled', error: settled[i].reason?.message })),
  };
}
