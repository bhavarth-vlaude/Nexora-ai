import { state, h, api, streamChat, button, head, empty, select, download, toast, need } from '../core.js';
import { mdNode, highlight } from '../markdown.js';

const STARTER = { 'index.html': '<!doctype html>\n<link rel="stylesheet" href="style.css">\n<h1>Hello from NEXORA</h1>\n<button id="b">Click</button>\n<script src="app.js"></script>\n', 'style.css': 'body { font-family: sans-serif; padding: 24px; }\n', 'app.js': "document.querySelector('#b').onclick = () => alert?.('hi');\nconsole.log('ready');\n" };
const validPath = (p) => /^[\w.-]+(\/[\w.-]+)*$/.test(p) && !p.split('/').includes('..') && p.length < 100;
export function parseFiles(text) {
  const out = {};
  for (const m of text.matchAll(/^(```+)[^\n]*?path=([^\s`]+)[^\n]*\n([\s\S]*?)^\1\s*$/gm)) if (validPath(m[2])) out[m[2]] = m[3];
  return out;
}
export function bundle(files) {
  return (files['index.html'] || '<p>Add an index.html file to preview.</p>')
    .replace(/<link[^>]+href=["'](?:\.\/)?([^"']+\.css)["'][^>]*>/gi, (m, p) => files[p] != null ? `<style>${files[p]}</style>` : m)
    .replace(/<script([^>]*)\ssrc=["'](?:\.\/)?([^"']+)["']([^>]*)><\/script>/gi, (m, a, p, b) => files[p] != null ? `<script${a}${b}>${files[p].replace(/<\/script/gi, '<\\/script')}</script>` : m);
}

export async function code(ctx) {
  let projects = await api('/api/data/projects');
  let project = projects[0] || null, active = 'index.html', conversation = null, controller = null;
  const tree = h('div.stack'), picker = h('div.row'), ta = h('textarea', { spellcheck: false, 'aria-label': 'Code editor' }), pre = h('pre', { 'aria-hidden': 'true' });
  const preview = h('div'), answer = h('div.stack');
  const ask = h('textarea', { placeholder: 'e.g. Build a simple habit tracker page · Explain app.js · Why does my button not work? · Plan a portfolio site', maxLength: 8000 });
  const paint = () => { pre.innerHTML = highlight(ta.value) + '\n'; };
  ta.addEventListener('input', () => { project.files[active] = ta.value; paint(); });
  ta.addEventListener('scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } });

  const save = async () => { if (project) await api('/api/data/projects/' + project.id, { method: 'PATCH', body: { files: project.files, name: project.name } }); };
  function run() {
    const frame = h('iframe.preview', { src: '/preview-frame', sandbox: 'allow-scripts', title: 'Project preview' });
    const onReady = (e) => { if (e.source === frame.contentWindow && e.data === 'preview-ready') { removeEventListener('message', onReady); frame.contentWindow.postMessage(bundle(project.files), '*'); } };
    addEventListener('message', onReady);
    ctx.onCleanup(() => removeEventListener('message', onReady));
    preview.replaceChildren(frame);
  }
  function draw() {
    picker.replaceChildren(
      projects.length ? select(projects.map((p) => [p.id, p.name]), project.id, { 'aria-label': 'Project', onchange: (e) => { project = projects.find((p) => p.id === e.target.value); active = Object.keys(project.files)[0]; conversation = null; answer.replaceChildren(); draw(); run(); } }) : '',
      button('+ New project', async () => {
        const name = prompt('Project name', 'My project')?.trim();
        if (!name) return;
        project = await api('/api/data/projects', { body: { name: name.slice(0, 80), files: { ...STARTER } } });
        projects = [project, ...projects]; active = 'index.html'; conversation = null; draw(); run();
      }, '.primary'),
      project && button('Save', async () => { await save(); toast('Saved'); }),
      project && button('Run ▶', run),
      project && button('Export file', () => download(active.split('/').pop(), ta.value)),
      project && button('Delete project', async () => { if (!confirm('Delete this project?')) return; await api('/api/data/projects/' + project.id, { method: 'DELETE' }); projects = projects.filter((p) => p !== project); project = projects[0] || null; active = 'index.html'; draw(); }));
    ide.hidden = !project;
    none.hidden = Boolean(project);
    if (!project) return;
    if (!(active in project.files)) active = Object.keys(project.files)[0];
    ta.value = project.files[active] || ''; paint();
    tree.replaceChildren(
      ...Object.keys(project.files).sort().map((f) => h('div.item', { class: f === active ? 'on' : '' }, h('button.t', { type: 'button', onclick: () => { active = f; draw(); } }, f),
        h('button.btn.small', { type: 'button', 'aria-label': 'Delete ' + f, onclick: () => { if (confirm(`Delete ${f}?`)) { delete project.files[f]; draw(); } } }, '×'))),
      h('button.btn.small', { type: 'button', onclick: () => { const f = prompt('File path')?.trim(); if (f && validPath(f)) { project.files[f] ??= ''; active = f; draw(); } else if (f) toast('Invalid file path', true); } }, '+ File'));
  }
  async function assist() {
    if (!ask.value.trim() || !project) return;
    const context = Object.entries(project.files).map(([p, c]) => `--- ${p} ---\n${c}`).join('\n').slice(0, 45_000);
    let raw = '', error = null;
    controller = new AbortController();
    const live = h('div.card', h('span.spinner'));
    answer.replaceChildren(live);
    await streamChat({ mode: 'code', conversationId: conversation, message: ask.value.trim(), context, providers: [state.model] }, (ev) => {
      if (ev.conversationId) conversation = ev.conversationId;
      if (ev.delta) { raw += ev.delta; live.replaceChildren(mdNode(raw)); }
      if (ev.error) error = ev.error;
    }, controller.signal);
    if (error) return answer.append(h('div.notice', error));
    const changed = parseFiles(raw);
    if (Object.keys(changed).length) answer.prepend(h('div.notice', `Proposed changes: ${Object.keys(changed).join(', ')} `, button('Apply and save', async () => { Object.assign(project.files, changed); active = Object.keys(changed)[0]; draw(); run(); await save(); toast('Applied'); }, '.small.primary')));
  }
  ctx.onCleanup(() => controller?.abort());

  const ide = h('div.ide', h('div.card', tree), h('div.editor', pre, ta), preview);
  const none = empty('Create a project to start building.');
  const page = h('div.stack', head('NEXORA Build', 'Edit, preview and ask the coding assistant. Preview runs HTML, CSS and JavaScript in a sandbox.'),
    need(state.status.models.some((m) => m.ready), 'An AI model', 'ANTHROPIC_API_KEY or GEMINI_API_KEY'),
    picker, none, ide, h('div.card.stack', h('h3', 'Coding assistant'), ask, button('Ask', assist, '.primary')), answer);
  draw();
  if (project) run();
  return page;
}
