import { randomUUID } from 'node:crypto';
import { config, plans } from './config.js';
import { HttpError, json, readJson, cookies, setCookie, rateLimit, str, uuid, checkFile } from './http.js';
import { sb, db, storage, configured, getSession, saveSession, clearSession, pkce } from './supabase.js';
import { llms, pickLlm, complete, parseJson, media, webSearch, trends, CATEGORIES } from './providers.js';
import * as prompts from './prompts.js';

const callback = (next) => `${config.appUrl}/auth/callback?next=${encodeURIComponent(next)}`;
const password = (v) => { if (typeof v !== 'string' || v.length < 8 || v.length > 72) throw new HttpError(400, 'Password must be 8 to 72 characters.'); return v; };
const email = (v) => { const s = str(v, 'email', 254); if (!/^\S+@\S+\.\S+$/.test(s)) throw new HttpError(400, 'Invalid email.'); return s; };
const oauth = async () => {
  if (!configured()) return [];
  try { const s = await sb('/auth/v1/settings'); return ['google', 'apple', 'x'].filter((p) => s.external?.[p]); }
  catch { return []; }
};

// Row types the browser may list, save and delete directly. Only these columns are writable.
const TABLES = {
  creator_profiles: ['name', 'niche', 'platform', 'audience', 'language', 'goals', 'is_active'],
  saved_trends: ['topic', 'data'],
  research_history: [],
  generated_images: [],
  generated_videos: [],
  scripts: ['topic', 'data'],
  projects: ['name', 'files'],
  conversations: ['title'],
  notifications: ['is_read'],
};
const creatable = ['creator_profiles', 'saved_trends', 'projects', 'scripts'];

async function activeProfile(d) {
  const rows = await d.select('creator_profiles', 'select=*&order=is_active.desc,created_at.desc&limit=1');
  return rows[0] || null;
}
const usage = (d, user_id, kind, provider) => d.insert('usage_events', { user_id, kind, provider }).catch((e) => console.error('usage:', e.message));

async function enforcePlan(d, kind) {
  const sub = (await d.select('subscriptions', 'select=plan'))[0];
  const limit = plans[sub?.plan || 'free']?.monthlyLimits[kind];
  if (limit == null) return;
  const since = new Date(new Date().setUTCDate(1)).toISOString().slice(0, 10);
  const rows = await d.select('usage_events', `select=id&kind=eq.${kind}&created_at=gte.${since}&limit=${limit}`);
  if (rows.length >= limit) throw new HttpError(402, `Monthly ${kind} limit of your plan reached.`);
}

export async function api(req, res, url) {
  const path = url.pathname;
  const method = req.method;
  const ip = req.socket.remoteAddress;
  if (method !== 'GET') {
    // CSRF defence: same-site cookies, plus a JSON content type and a matching Origin.
    const origin = req.headers.origin;
    if (origin && origin !== new URL(config.appUrl).origin) throw new HttpError(403, `Blocked request from ${origin}. Set APP_URL to the address you open.`);
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'JSON only.');
  }

  // ---------- public ----------
  if (path === '/api/status' && method === 'GET') {
    return json(res, 200, {
      supabase: configured(),
      oauth: await oauth(),
      models: Object.entries(llms).map(([id, p]) => ({ id, label: p.label, ready: p.ready(), model: p.ready() ? p.model() : null, env: p.env })),
      image: { ready: media.image.ready(), aspects: media.image.aspects, sizes: media.image.sizes, env: media.image.env },
      video: { ready: media.video.ready(), aspects: media.video.aspects, sizes: media.video.sizes, env: media.video.env },
      search: Boolean(config.tavily.key), youtube: Boolean(config.youtube.key),
      categories: CATEGORIES,
    });
  }
  if (path.startsWith('/api/auth/') && method === 'POST') {
    rateLimit('auth:' + ip, 15);
    const b = await readJson(req, 10_000);
    const action = path.slice('/api/auth/'.length);
    if (action === 'signup') {
      const data = await sb(`/auth/v1/signup?redirect_to=${encodeURIComponent(callback('/onboarding'))}`, { method: 'POST', body: { email: email(b.email), password: password(b.password), data: { name: str(b.name || 'Creator', 'name', 80) }, ...pkce(res) } });
      if (data.access_token) saveSession(res, data);
      return json(res, 200, { verify: !data.access_token });
    }
    if (action === 'login') {
      saveSession(res, await sb('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email(b.email), password: password(b.password) } }));
      return json(res, 200, { ok: true });
    }
    if (action === 'forgot') {
      await sb(`/auth/v1/recover?redirect_to=${encodeURIComponent(callback('/reset'))}`, { method: 'POST', body: { email: email(b.email), ...pkce(res) } });
      return json(res, 200, { ok: true });
    }
    if (action === 'logout') {
      const s = await getSession(req, res);
      if (s) await sb('/auth/v1/logout?scope=local', { method: 'POST', token: s.token }).catch(() => {});
      clearSession(res);
      return json(res, 200, { ok: true });
    }
  }
  if (path.startsWith('/auth/oauth/') && method === 'GET') {
    const provider = path.split('/')[3];
    if (!(await oauth()).includes(provider)) return redirect(res, '/login?error=' + encodeURIComponent('That sign-in provider is not enabled yet.'));
    const q = new URLSearchParams({ provider, redirect_to: callback('/dashboard'), ...pkce(res) });
    return redirect(res, `${config.supabaseUrl}/auth/v1/authorize?${q}`);
  }
  if (path === '/auth/callback' && method === 'GET') {
    const code = url.searchParams.get('code');
    const next = ['/dashboard', '/onboarding', '/reset'].includes(url.searchParams.get('next')) ? url.searchParams.get('next') : '/dashboard';
    try {
      if (!code) throw new Error(url.searchParams.get('error_description') || 'Sign-in was cancelled.');
      saveSession(res, await sb('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: cookies(req).nx_pkce } }));
      setCookie(res, 'nx_pkce', '', 0);
      return redirect(res, next);
    } catch (err) {
      return redirect(res, '/login?error=' + encodeURIComponent(err.message + ' If you just verified your email, log in with your password.'));
    }
  }

  // ---------- everything below needs a session ----------
  const session = await getSession(req, res);
  if (!session) throw new HttpError(configured() ? 401 : 503, configured() ? 'Please log in.' : 'Supabase is not configured.');
  const { token, user } = session;
  const d = db(token);
  const own = { user_id: user.id };

  if (path === '/api/me') {
    return json(res, 200, { email: user.email, name: user.user_metadata?.name || user.user_metadata?.full_name || user.email.split('@')[0], profile: await activeProfile(d) });
  }
  if (path === '/api/auth-password' && method === 'POST') {
    const b = await readJson(req, 10_000);
    await sb('/auth/v1/user', { method: 'PUT', token, body: { password: password(b.password) } });
    return json(res, 200, { ok: true });
  }

  if (path.startsWith('/api/media/') && method === 'GET') {
    const file = path.slice('/api/media/'.length);
    if (!new RegExp(`^${user.id}/[\\w-]+\\.(png|jpg|webp|mp4)$`).test(file)) throw new HttpError(404, 'Not found');
    const r = await storage.download(token, file);
    res.writeHead(200, { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'private, max-age=3600', ...(url.searchParams.has('download') ? { 'content-disposition': 'attachment' } : {}) });
    return res.end(Buffer.from(await r.arrayBuffer()));
  }

  const dm = path.match(/^\/api\/data\/(\w+)(?:\/([^/]+))?$/);
  if (dm) {
    const [, table, id] = dm;
    if (!Object.hasOwn(TABLES, table)) throw new HttpError(404, 'Not found');
    const pick = (b) => Object.fromEntries(TABLES[table].filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
    if (method === 'GET') {
      let q = `select=*&order=created_at.desc&limit=${id ? 1 : 100}`;
      if (id) q += `&id=eq.${uuid(id)}`;
      const s = (url.searchParams.get('q') || '').replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 60);
      if (s && table === 'conversations') q += `&title=ilike.*${encodeURIComponent(s)}*`;
      return json(res, 200, await d.select(table, q));
    }
    if (method === 'DELETE' && id) {
      if (table.startsWith('generated_')) {
        const row = (await d.select(table, `select=path&id=eq.${uuid(id)}`))[0];
        if (row?.path) await storage.remove(token, row.path).catch(() => {});
      }
      await d.remove(table, `id=eq.${uuid(id)}`);
      return json(res, 200, { ok: true });
    }
    const row = pick(await readJson(req, 1_500_000));
    if (!Object.keys(row).length) throw new HttpError(400, 'Nothing to save.');
    if (table === 'creator_profiles' && row.is_active) await d.update(table, `user_id=eq.${user.id}`, { is_active: false });
    if (method === 'POST' && !id && creatable.includes(table)) return json(res, 200, await d.insert(table, { ...row, ...own }));
    if (method === 'PATCH' && id) return json(res, 200, await d.update(table, `id=eq.${uuid(id)}`, row));
    throw new HttpError(405, 'Method not allowed');
  }

  if (path === '/api/messages' && method === 'GET') {
    return json(res, 200, await d.select('messages', `select=id,role,content,model,files,created_at&conversation_id=eq.${uuid(url.searchParams.get('conversation'))}&order=created_at.asc,seq.asc&limit=500`));
  }
  if (path === '/api/usage') {
    const rows = await d.select('usage_events', `select=kind,provider,created_at&created_at=gte.${new Date(Date.now() - 30 * 864e5).toISOString()}&order=created_at.desc&limit=1000`);
    const sub = (await d.select('subscriptions', 'select=plan'))[0];
    return json(res, 200, { plan: sub?.plan || 'free', plans, rows });
  }
  if (method !== 'POST') throw new HttpError(404, 'Not found');

  rateLimit('ai:' + user.id, config.rateLimit);
  const b = await readJson(req);

  if (path === '/api/chat') return chat(res, d, user, b);

  if (path === '/api/trends') {
    const region = /^[A-Z]{2}$/.test(b.region) ? b.region : 'IN';
    const category = CATEGORIES.includes(b.category) ? b.category : 'All';
    const fresh = ['day', 'week', 'month'].includes(b.fresh) ? b.fresh : 'week';
    const out = await trends({ region, category, fresh });
    await usage(d, user.id, 'trends', 'trends');
    return json(res, 200, out);
  }
  if (path === '/api/trends/analyze') {
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 12).map((x, i) => ({ i, title: String(x.title).slice(0, 300), source: String(x.source).slice(0, 30), context: String(x.context || '').slice(0, 300), indicator: String(x.indicator || '').slice(0, 60) }));
    if (!items.length) throw new HttpError(400, 'No trends to analyse.');
    const out = parseJson(await complete(b.provider, prompts.trendAnalysis(await activeProfile(d)), JSON.stringify(items)));
    await usage(d, user.id, 'chat', 'analysis');
    return json(res, 200, out);
  }

  if (path === '/api/script') {
    await enforcePlan(d, 'chat');
    const fields = ['topic', 'niche', 'audience', 'platform', 'duration', 'language', 'tone', 'format', 'mode'];
    const input = Object.fromEntries(fields.map((k) => [k, String(b[k] || '').slice(0, k === 'topic' ? 2000 : 200)]));
    str(input.topic, 'topic', 2000);
    const out = parseJson(await complete(b.provider, prompts.script(await activeProfile(d)), Object.entries(input).map(([k, v]) => `${k}: ${v || 'you decide'}`).join('\n')));
    if (!Array.isArray(out.hooks) || !out.script) throw new HttpError(502, 'The model returned an incomplete script. Please try again.');
    const row = await d.insert('scripts', { ...own, topic: input.topic.slice(0, 300), data: { input, ...out } });
    await usage(d, user.id, 'chat', 'script');
    return json(res, 200, row);
  }
  if (path === '/api/text') {
    const system = { lessai: prompts.lessAI, review: prompts.review, image: prompts.enhance('image'), video: prompts.enhance('video') }[b.task];
    if (!system) throw new HttpError(400, 'Unknown task.');
    const text = await complete(b.provider, system, str(b.input, 'text', 30_000));
    await usage(d, user.id, 'chat', b.task);
    return json(res, 200, { text });
  }

  if (path === '/api/research') {
    await enforcePlan(d, 'research');
    const query = str(b.query, 'question', 400);
    const prior = b.id ? (await d.select('research_history', `select=*&id=eq.${uuid(b.id)}`))[0] : null;
    const [providerId] = pickLlm(b.provider);
    const sources = await webSearch(prior ? `${prior.query} ${query}`.slice(0, 400) : query);
    if (!sources.length) throw new HttpError(404, 'No sources found for that question.');
    const context = sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.url}\n${s.date || ''}\n${s.snippet}`).join('\n\n');
    const history = prior ? `Earlier question: ${prior.query}\nEarlier answer (its citation numbers refer to different sources):\n${prior.answer.slice(0, 6000)}\n\nFollow-up ` : '';
    const answer = await complete(providerId, prompts.research, `${history}Question: ${query}\n\nSources:\n${context}`);
    const row = await d.insert('research_history', { ...own, query, answer, sources });
    await usage(d, user.id, 'research', providerId);
    return json(res, 200, row);
  }

  if (path === '/api/generate/image' || path === '/api/generate/video') {
    const kind = path.split('/').pop();
    const m = media[kind];
    if (!m.ready()) throw new HttpError(503, `${m.label} is not connected. Add ${m.env}.`);
    await enforcePlan(d, kind);
    const long = await getSession(req, res, 900);
    if (!long) throw new HttpError(401, 'Please log in.');
    const jobDb = db(long.token);
    const prompt = str(b.prompt, 'prompt', 4000);
    const aspect = m.aspects.includes(b.aspect) ? b.aspect : m.aspects[0];
    const size = m.sizes.includes(b.size) ? b.size : m.sizes[0];
    const images = (Array.isArray(b.images) ? b.images : []).slice(0, 3).map(checkFile);
    if (images.some((f) => !f.mime.startsWith('image/'))) throw new HttpError(400, 'References must be images.');
    const full = b.style ? `${prompt}\nStyle: ${String(b.style).slice(0, 60)}` : prompt;
    const table = `generated_${kind}s`;
    const row = await d.insert(table, { ...own, prompt, settings: { aspect, size, style: b.style || null }, status: 'processing' });
    // Generation can take minutes: answer now, finish in the background, client polls the row.
    (async () => {
      try {
        const out = await m.run({ prompt: full, images, aspect, size });
        const ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4' }[out.mime] || 'png';
        const file = `${user.id}/${randomUUID()}.${ext}`;
        await storage.upload(long.token, file, out.buf, out.mime);
        await jobDb.update(table, `id=eq.${row.id}`, { status: 'done', path: file });
        await usage(jobDb, user.id, kind, 'gemini');
        await jobDb.insert('notifications', { ...own, message: `Your ${kind} is ready.`, link: `/${kind}` });
      } catch (err) {
        console.error(kind, err.message);
        await jobDb.update(table, `id=eq.${row.id}`, { status: 'failed', error: (err.status ? err.message : 'Generation or upload failed.').slice(0, 500) }).catch(() => {});
      }
    })();
    return json(res, 202, row);
  }
  throw new HttpError(404, 'Not found');
}

function redirect(res, to) { res.writeHead(302, { location: to }); res.end(); }

async function chat(res, d, user, b) {
  const ids = [...new Set(Array.isArray(b.providers) && b.providers.length ? b.providers : ['auto'])].slice(0, 3);
  const chosen = ids.map(pickLlm);
  await enforcePlan(d, 'chat');
  const files = (Array.isArray(b.files) ? b.files : []).slice(0, 4).map(checkFile).map(({ name, mime, data }) => ({ name, mime, data }));
  const isCode = b.mode === 'code';
  const text = b.regenerate ? '' : str(b.message, 'message', 60_000);
  let conv = b.conversationId ? (await d.select('conversations', `select=*&id=eq.${uuid(b.conversationId)}`))[0] : null;
  if (b.conversationId && !conv) throw new HttpError(404, 'Conversation not found.');
  if (b.regenerate && !conv) throw new HttpError(400, 'Nothing to regenerate.');
  if (!conv) conv = await d.insert('conversations', { user_id: user.id, title: text.slice(0, 60) || 'New chat', mode: isCode ? 'code' : 'chat' });
  let history = await d.select('messages', `select=id,role,content,files,model,created_at&conversation_id=eq.${conv.id}&order=created_at.desc,seq.desc&limit=200`);
  history.reverse();
  const replaced = [];
  if (b.regenerate) {
    while (history.at(-1)?.role === 'assistant') replaced.push(history.pop().id);
    if (!history.length) throw new HttpError(400, 'Nothing to regenerate.');
  } else {
    history.push(await d.insert('messages', { conversation_id: conv.id, user_id: user.id, role: 'user', content: text, files: files.length ? files : null }));
  }
  // One answer per turn goes back to the model (compare mode stores several).
  const messages = history.slice(-30).reduce((a, m) => {
    const next = { role: m.role, content: m.content, files: m.files || undefined };
    if (a.at(-1)?.role !== m.role) a.push(next);
    else if (m.role === 'user') a[a.length - 1] = next;
    return a;
  }, []);
  if (messages[0]?.role === 'assistant') messages.shift();
  if (isCode && b.context) messages.at(-1).content += `\n\nCurrent project files:\n${String(b.context).slice(0, 45_000)}`;

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  send({ conversationId: conv.id });
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const system = isCode ? prompts.code : prompts.chat(await activeProfile(d));
  const answers = await Promise.all(chosen.map(async ([id, p]) => {
    let out = '';
    try {
      for await (const delta of p.stream({ system, messages, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(300_000)]) })) { out += delta; send({ provider: id, delta }); }
      if (!out) throw new HttpError(502, `${p.label} returned an empty response.`);
    } catch (err) {
      if (!stop.signal.aborted) send({ provider: id, error: err.status ? err.message : `${p.label} request failed.` });
    }
    return { id, out };
  }));
  if (answers.some((a) => a.out)) for (const id of replaced) await d.remove('messages', `id=eq.${id}`);
  for (const { id, out } of answers) {
    if (!out) continue;
    await d.insert('messages', { conversation_id: conv.id, user_id: user.id, role: 'assistant', content: out, model: id });
    await usage(d, user.id, 'chat', id);
  }
  send({ done: true });
  res.end();
}
