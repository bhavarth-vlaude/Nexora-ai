import { demoApi, demoChat } from './demo.js';

export const state = { status: null, me: null, demo: false, model: 'auto' };

// h('div.card', {onclick}, child, ...) - text is always inserted as text, never as HTML.
export function h(sel, props, ...kids) {
  const [tag, ...classes] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

export const go = (path) => { history.pushState({}, '', path); dispatchEvent(new Event('popstate')); };
export const toast = (message, bad) => {
  const t = h('div.toast' + (bad ? '.bad' : ''), message);
  document.querySelector('#toasts').append(t);
  setTimeout(() => t.remove(), 6000);
};

export async function api(path, { method, body } = {}) {
  method ||= body ? 'POST' : 'GET';
  if (state.demo) return demoApi(path, method, body);
  const res = await fetch(path, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.me) { state.me = null; go('/login'); }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export async function streamChat(body, onEvent, signal) {
  if (state.demo) return demoChat(body, onEvent);
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Request failed');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const parts = buf.split('\n\n');
    buf = parts.pop();
    for (const p of parts) if (p.startsWith('data: ')) onEvent(JSON.parse(p.slice(6)));
  }
}

// Run an async action with a busy button and a readable error.
export async function busy(btn, fn) {
  const old = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(h('span.spinner'));
  try { return await fn(); }
  catch (err) { toast(err.message, true); }
  finally { btn.disabled = false; btn.replaceChildren(...old); }
}
export const button = (label, fn, cls = '') => h('button.btn' + cls, { type: 'button', onclick: (e) => busy(e.currentTarget, () => fn(e)) }, label);
export const select = (options, value, props = {}) => {
  const s = h('select', props, options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, l); }));
  if (value != null) s.value = value;
  return s;
};
export const field = (label, control) => h('label', label, control);
export const head = (title, sub) => h('div.head', h('h2', title), h('p.muted', sub));
export const empty = (text) => h('div.empty', text);
export const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('Copy failed', true));
export const download = (name, text, type = 'text/plain') => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
export const safeLink = (url, label) => /^https?:\/\//.test(url || '') ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label) : h('span', label);
export const readFile = (file) => new Promise((ok, fail) => {
  if (file.size > 8 * 1024 * 1024) return fail(new Error(`${file.name} is larger than 8 MB`));
  const r = new FileReader();
  r.onload = () => ok({ name: file.name, data: String(r.result).split(',')[1] });
  r.onerror = () => fail(new Error('Could not read file'));
  r.readAsDataURL(file);
});
export function filePicker(accept, max, onChange) {
  let files = [];
  const chips = h('div.row');
  const draw = () => chips.replaceChildren(...files.map((f, i) => h('button.badge', { type: 'button', title: 'Remove', onclick: () => { files.splice(i, 1); draw(); } }, f.name + ' ✕')));
  const input = h('input', { type: 'file', accept, multiple: max > 1, hidden: true, onchange: async () => {
    try { for (const f of input.files) if (files.length < max) files.push(await readFile(f)); } catch (e) { toast(e.message, true); }
    input.value = ''; draw(); onChange?.(files);
  } });
  return { input, chips, open: () => input.click(), get: () => files, clear: () => { files = []; draw(); } };
}
export const need = (ok, what, env) => ok || state.demo ? null : h('div.notice', `${what} is not connected. Add ${env} to .env.local and restart the server.`);
