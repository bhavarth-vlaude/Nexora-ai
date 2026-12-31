import { state, h, api, button, field, select, head, empty, copy, download, safeLink, filePicker, need, toast } from '../core.js';
import { mdNode } from '../markdown.js';

const STYLES = ['None', 'Cinematic', 'Photorealistic', '3D', 'Anime', 'Minimalist', 'Commercial photography', 'Digital art', 'Thumbnail design'];
const KINDS = ['Cinematic', 'Animated story', 'Product advertisement', 'Short-form social video', 'Visual storytelling sequence'];

async function studio(kind, ctx) {
  const video = kind === 'video';
  const info = state.status[kind];
  const prompt = h('textarea', { rows: 5, maxLength: 4000, placeholder: video ? 'Describe the scene, action and camera movement…' : 'Describe the image you want…' });
  const style = select(video ? KINDS : STYLES, video ? 'Cinematic' : 'None');
  const aspect = select(info.aspects, video ? '9:16' : '1:1');
  const size = select(info.sizes, info.sizes[0]);
  const picker = filePicker('image/png,image/jpeg,image/webp', 3);
  const gallery = h('div.grid');
  const table = `/api/data/generated_${kind}s`;
  let timer;

  async function load() {
    clearTimeout(timer);
    const rows = await api(table);
    if (!ctx.alive()) return;
    gallery.replaceChildren(...(rows.length ? rows.map((r) => {
      const src = r.path && `/api/media/${r.path}`;
      const stale = r.status === 'processing' && Date.now() - new Date(r.created_at) > 20 * 60_000;
      return h('article.card.stack',
        r.status === 'done' ? (video ? h('video.thumb', { src, controls: true, preload: 'metadata', playsInline: true }) : h('img.thumb', { src, alt: r.prompt, loading: 'lazy' }))
          : r.status === 'failed' || stale ? h('div.notice', r.error || 'Generation was interrupted. Please try again.')
          : h('div.stack', h('div.skeleton'), h('p.muted.small', h('span.spinner'), ` Generating… ${Math.round((Date.now() - new Date(r.created_at)) / 1000)}s`)),
        h('p.small.muted', r.prompt.slice(0, 120)),
        h('div.row', src && h('a.btn.small', { href: src + '?download', download: '' }, 'Download'),
          button('Reuse prompt', () => { prompt.value = r.prompt; }, '.small'),
          button('Delete', async () => { await api(`${table}/${r.id}`, { method: 'DELETE' }); await load(); }, '.small')));
    }) : [empty(`Your ${kind}s will appear here.`)]));
    if (rows.some((r) => r.status === 'processing' && Date.now() - new Date(r.created_at) < 20 * 60_000)) timer = setTimeout(() => load().catch(() => {}), 4000);
  }
  ctx.onCleanup(() => clearTimeout(timer));
  await load();

  return h('div.stack', head(video ? 'AI Video Studio' : 'AI Image Studio', video ? 'Text to video and image animation.' : 'Text to image and image to image.'),
    h('div.row', h('span.badge.' + (info.ready ? 'ok' : 'off'), info.ready ? '● Gemini configured' : '○ Provider not connected')),
    need(info.ready, video ? 'Video generation' : 'Image generation', info.env),
    h('div.studio',
      h('div.card.stack', field('Prompt', prompt),
        button('✨ Enhance prompt', async () => { prompt.value = (await api('/api/text', { body: { task: kind, input: prompt.value, provider: state.model } })).text; }, '.small'),
        field(video ? 'Video type' : 'Style', style), field('Aspect ratio', aspect), field('Resolution', size),
        video && h('p.muted.small', 'Clip length is chosen by the model; the API documents no duration setting.'),
        h('button.btn', { type: 'button', onclick: picker.open }, video ? '🖼 Add image to animate' : '🖼 Add reference images (up to 3)'), picker.input, picker.chips,
        button('Generate', async () => {
          if (!prompt.value.trim()) return toast('Write a prompt first.', true);
          await api(`/api/generate/${kind}`, { body: { prompt: prompt.value, style: style.value === 'None' ? '' : style.value, aspect: aspect.value, size: size.value, images: picker.get() } });
          await load();
        }, '.primary')),
      gallery));
}
export const imageStudio = (ctx) => studio('image', ctx);
export const videoStudio = (ctx) => studio('video', ctx);

export async function research() {
  const query = h('textarea', { placeholder: 'What do you want to find out?', maxLength: 400 });
  const out = h('div.stack'), history = h('div.stack');
  const report = (r) => `# ${r.query}\n\n${r.answer}\n\n## Sources\n${r.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`).join('\n')}\n`;
  const ask = async (q, id) => { show(await api('/api/research', { body: { query: q, id, provider: state.model } })); await loadHistory(); };
  function show(r) {
    const follow = h('input', { placeholder: 'Ask a follow-up…', maxLength: 400 });
    out.replaceChildren(h('article.card.stack', h('h3', r.query), mdNode(r.answer),
      h('div.row', button('Copy', () => copy(report(r)), '.small'), button('Export .md', () => download('research.md', report(r), 'text/markdown'), '.small')),
      h('div.row', follow, button('Ask', () => ask(follow.value, r.id)))),
    h('h3', 'Sources'), h('div.grid', r.sources.map((s, i) => h('div.card.stack.small', h('strong', `[${i + 1}] `, safeLink(s.url, s.title)), h('p.muted', s.snippet.slice(0, 220)), s.date && h('p.muted', s.date)))));
  }
  async function loadHistory() {
    const rows = await api('/api/data/research_history');
    history.replaceChildren(h('h3', 'History'), ...(rows.length ? rows.slice(0, 20).map((r) => h('div.item', h('button.t', { type: 'button', onclick: () => show(r) }, r.query), button('🗑', async () => { await api('/api/data/research_history/' + r.id, { method: 'DELETE' }); await loadHistory(); }, '.small'))) : [h('p.muted.small', 'No research yet.')]));
  }
  await loadHistory();
  return h('div.stack', head('NEXORA Research', 'Live web search, answers grounded in cited sources.'),
    need(state.status.search, 'Web search', 'TAVILY_API_KEY'),
    h('div.card.stack', query, button('Research', () => ask(query.value), '.primary')), out, history);
}
