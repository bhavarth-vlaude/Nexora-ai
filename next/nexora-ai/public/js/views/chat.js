import { state, h, api, streamChat, toast, button, head, empty, copy, filePicker, need, busy } from '../core.js';
import { mdNode } from '../markdown.js';

const label = (id) => state.status.models.find((m) => m.id === id)?.label || id || 'AI';

export async function chat(ctx) {
  let current = null, controller = null;
  const list = h('div.list'), msgs = h('div.msgs');
  const search = h('input', { type: 'search', placeholder: 'Search chats', oninput: () => { clearTimeout(search.t); search.t = setTimeout(loadList, 250); } });
  const input = h('textarea', { placeholder: 'Message NEXORA… (Enter to send, Shift+Enter for a new line)', 'aria-label': 'Message' });
  const picker = filePicker('image/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.py,.html,.css', 4);
  const ready = state.status.models.filter((m) => m.ready || state.demo);
  const compare = h('div.row', { hidden: true }, state.status.models.map((m) => h('label.row', h('input', { type: 'checkbox', value: m.id, disabled: !(m.ready || state.demo), checked: ready.slice(0, 2).some((r) => r.id === m.id), style: 'width:auto' }), m.label)));
  const sendBtn = h('button.btn.primary', { type: 'button', onclick: () => send() }, 'Send');
  const stopBtn = h('button.btn', { type: 'button', hidden: true, onclick: () => controller?.abort() }, 'Stop');

  const bubble = (model, text) => {
    const body = mdNode(text);
    const el = h('div.msg.card', h('div.row.between', h('span.badge', label(model)), h('button.btn.small', { type: 'button', onclick: () => copy(el.raw) }, 'Copy')), body);
    el.raw = text;
    el.set = (t) => { el.raw = t; body.innerHTML = mdNode(t).innerHTML; };
    return el;
  };
  function draw(rows) {
    msgs.replaceChildren();
    let group = null;
    for (const m of rows) {
      if (m.role === 'user') { group = null; msgs.append(h('div.msg.user', m.content, (m.files || []).map((f) => h('div.badge', f.name)))); }
      else { if (!group) msgs.append(group = h('div.answers')); group.append(bubble(m.model, m.content)); }
    }
    if (rows.at(-1)?.role === 'assistant') msgs.append(h('div.row', button('↻ Regenerate', () => send(true), '.small')));
    if (!rows.length) msgs.append(empty('Ask anything. Attach images, PDFs or text files. Use Compare to see models side by side.'));
  }
  async function open(id) {
    if (controller) return toast('Wait for the answer to finish, or press Stop.');
    current = id;
    draw(id ? await api('/api/messages?conversation=' + id) : []);
    loadList();
  }
  async function loadList() {
    const rows = (await api('/api/data/conversations?q=' + encodeURIComponent(search.value))).filter((c) => c.mode !== 'code');
    list.replaceChildren(...(rows.length ? rows.map((c) => h('div.item', { class: c.id === current ? 'on' : '' },
      h('button.t', { type: 'button', title: c.title, onclick: () => open(c.id).catch((e) => toast(e.message, true)) }, c.title),
      button('✎', async () => { const title = prompt('Rename chat', c.title); if (title?.trim()) { await api('/api/data/conversations/' + c.id, { method: 'PATCH', body: { title: title.trim().slice(0, 100) } }); loadList(); } }, '.small'),
      button('🗑', async () => { if (!confirm('Delete this chat?')) return; await api('/api/data/conversations/' + c.id, { method: 'DELETE' }); if (c.id === current) await open(null); else loadList(); }, '.small'))) : [h('p.muted.small', 'No chats found.')]));
  }
  async function send(regenerate = false) {
    const text = input.value.trim();
    if (controller || (!regenerate && !text)) return;
    const files = regenerate ? [] : picker.get();
    const providers = compare.hidden ? [state.model] : [...compare.querySelectorAll('input:checked')].map((c) => c.value);
    if (!providers.length) return toast('Select at least one model to compare.', true);
    controller = new AbortController();
    sendBtn.disabled = true; stopBtn.hidden = false;
    if (!regenerate) {
      if (msgs.querySelector('.empty')) msgs.replaceChildren();
      msgs.append(h('div.msg.user', text, files.map((f) => h('div.badge', f.name))));
    }
    const group = h('div.answers'), out = {};
    for (const id of providers) { out[id] = bubble(id === 'auto' ? '' : id, ''); out[id].append(h('span.spinner')); group.append(out[id]); }
    msgs.append(group);
    let failed = false, started = false;
    try {
      await streamChat({ conversationId: current, message: text, providers, files, regenerate }, (ev) => {
        if (ev.conversationId) { current = ev.conversationId; started = true; input.value = ''; picker.clear(); }
        const b = out[ev.provider] || (ev.provider && out.auto);
        if (!b) return;
        if (out.auto) b.querySelector('.badge').textContent = label(ev.provider);
        b.querySelector('.spinner')?.remove();
        if (ev.delta) b.set(b.raw + ev.delta);
        if (ev.error) { failed = true; b.append(h('div.notice', ev.error)); }
      }, controller.signal);
    } catch (e) {
      if (e.name !== 'AbortError') { failed = true; toast(e.message, true); if (!started) group.remove(); }
    }
    controller = null; sendBtn.disabled = false; stopBtn.hidden = true;
    if (!ctx.alive()) return;
    if (!failed && !state.demo) draw(await api('/api/messages?conversation=' + current));
    else group.querySelectorAll('.spinner').forEach((s) => s.remove());
    loadList();
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  ctx.onCleanup(() => controller?.abort());

  const page = h('div.stack', head('NEXORA Chat', 'Reason, write and understand images and files.'),
    need(state.status.models.some((m) => m.ready), 'An AI model', 'ANTHROPIC_API_KEY or GEMINI_API_KEY'),
    h('div.split',
      h('aside.stack', h('button.btn.primary', { type: 'button', onclick: () => open(null) }, '+ New chat'), search, list),
      h('section.stack', msgs, h('div.composer', compare, picker.chips, input, picker.input,
        h('div.row.between', h('div.row', h('button.btn.small', { type: 'button', onclick: picker.open }, '📎 Attach'), h('button.btn.small', { type: 'button', onclick: () => { compare.hidden = !compare.hidden; } }, '⇆ Compare')), h('div.row', stopBtn, sendBtn))))));
  draw([]);
  await loadList();
  const pending = sessionStorage.getItem('nx-prompt');
  if (pending) { sessionStorage.removeItem('nx-prompt'); input.value = pending; }
  return page;
}
