import { state, h, go, api, button, field, select, head, empty, copy, download, safeLink, need, toast } from '../core.js';
import { mdNode } from '../markdown.js';

let lastTrends = null; // keeps results when you move between pages

export async function trends() {
  const region = select([['IN', 'India'], ['US', 'United States'], ['GB', 'United Kingdom'], ['AE', 'UAE'], ['CA', 'Canada'], ['AU', 'Australia'], ['BR', 'Brazil'], ['JP', 'Japan']], 'IN');
  const category = select(state.status.categories, 'All');
  const fresh = select([['day', 'Past 24 hours'], ['week', 'Past week'], ['month', 'Past month']], 'week');
  const out = h('div.stack');
  const show = () => {
    if (!lastTrends) return out.replaceChildren(empty('Choose filters and press “Find trends”.'));
    const { items, sources, analysis = {} } = lastTrends;
    out.replaceChildren(
      h('div.row', sources.map((s) => h('span.badge.' + (s.ok ? 'ok' : 'off'), { title: s.error || '' }, s.ok ? `● ${s.name}` : `○ ${s.name}: ${s.error}`))),
      items.length ? h('div.row', button('✦ Analyse with AI (why, audience, angle)', async () => {
        const res = await api('/api/trends/analyze', { body: { items: items.slice(0, 12), provider: state.model } });
        lastTrends.analysis = Object.fromEntries((res.items || []).map((a) => [a.i, a]));
        show();
      })) : empty('No results. Check which sources are connected.'),
      h('div.grid', items.map((t, i) => {
        const a = analysis[i];
        return h('article.card.stack', h('div.row.between', h('span.badge', t.source), t.indicator && h('span.badge.ok', t.indicator)),
          h('h3', t.title), t.context && h('p.muted.small', t.context),
          h('p.small.muted', t.date && !isNaN(new Date(t.date)) ? 'Published ' + new Date(t.date).toLocaleDateString() : 'Date not provided', ' · ', t.url ? safeLink(t.url, 'Source ↗') : 'no link'),
          a && h('div.small.stack', h('span.badge', 'AI analysis'), [['Why it is trending', a.why], ['Audience relevance', a.relevance], ['Content opportunity', a.opportunity], ['Video angle', a.angle]].map(([k, v]) => h('p', h('strong', k + ': '), v || '—'))),
          h('div.row', button('Turn this trend into a viral video', () => {
            sessionStorage.setItem('nx-topic', [t.title, a?.angle && `Angle: ${a.angle}`, t.context && `Context: ${t.context}`, t.url && `Source: ${t.url}`].filter(Boolean).join('\n'));
            go('/scripts');
          }, '.primary.small'), button('Save', async () => { await api('/api/data/saved_trends', { body: { topic: t.title.slice(0, 300), data: { ...t, analysis: a || null } } }); toast('Trend saved'); }, '.small')));
      })));
  };
  show();
  return h('div.stack', head('Trend Radar', 'Live signals from Google Trends, YouTube and news. No invented scores.'),
    need(state.status.youtube, 'YouTube', 'YOUTUBE_API_KEY'), need(state.status.search, 'News search', 'TAVILY_API_KEY'),
    h('div.card.row', region, category, fresh, button('Find trends', async () => {
      lastTrends = await api('/api/trends', { body: { region: region.value, category: category.value, fresh: fresh.value } });
      show();
    }, '.primary')), out);
}

const MODES = ['YouTube Shorts', 'Instagram Reels', 'Long-form YouTube', 'Storytelling', 'Comedy', 'Educational entertainment', 'Food mini-vlog', 'Fitness entertainment', 'AI content'];

export async function scripts() {
  const p = state.me.profile || {};
  const f = {
    topic: h('textarea', { placeholder: 'What is the video about? Add real details — they make the script original.', maxLength: 2000 }),
    mode: select(MODES, MODES.includes(p.platform) ? p.platform : 'Instagram Reels'),
    niche: h('input', { value: p.niche || '' }), audience: h('input', { value: p.audience || '' }),
    platform: select(['Instagram Reels', 'YouTube Shorts', 'Long-form YouTube'], p.platform || 'Instagram Reels'),
    duration: select(['15 seconds', '30 seconds', '45 seconds', '60 seconds', '3 minutes', '8 minutes'], '30 seconds'),
    language: select(['Hinglish', 'English', 'Hindi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Spanish'], p.language || 'Hinglish'),
    tone: select(['Conversational', 'Funny', 'Dramatic', 'Calm expert', 'High energy'], 'Conversational'),
    format: select(['Talking head', 'Voiceover + B-roll', 'Mini-vlog', 'Skit', 'Listicle'], 'Talking head'),
  };
  const pending = sessionStorage.getItem('nx-topic');
  if (pending) { f.topic.value = pending.slice(0, 2000); sessionStorage.removeItem('nx-topic'); }
  const out = h('div.stack'), history = h('div.row');

  function show(row) {
    const d = row.data;
    const editor = h('textarea', { value: d.script, rows: 14 });
    const notes = h('div');
    const tags = (d.hashtags || []).map((t) => '#' + String(t).replace(/^#/, '')).join(' ');
    const scenes = d.scenes || [];
    out.replaceChildren(
      h('div.card.stack', h('h3', '5 hook options'), h('ol', { style: 'padding-left:20px' }, (d.hooks || []).map((x) => h('li', x))), h('div.notice', h('strong', 'Recommended: ' + (d.bestHook?.text || '')), h('br'), d.bestHook?.why || '')),
      h('div.card.stack', h('h3', 'Script'), editor,
        h('div.row', button('✨ Make It Less AI', async () => {
          editor.value = (await api('/api/text', { body: { task: 'lessai', input: editor.value, provider: state.model } })).text;
          await api('/api/data/scripts/' + row.id, { method: 'PATCH', body: { data: { ...d, script: (d.script = editor.value) } } });
        }), button('🔍 Honest review', async () => {
          notes.replaceChildren(mdNode((await api('/api/text', { body: { task: 'review', input: editor.value, provider: state.model } })).text));
        }), button('Save edits', async () => { await api('/api/data/scripts/' + row.id, { method: 'PATCH', body: { data: { ...d, script: (d.script = editor.value) } } }); toast('Saved'); }),
          button('Copy', () => copy(editor.value)), button('Export', () => download('script.md', `# ${d.title}\n\n${editor.value}\n\n## Scenes\n${scenes.map((s) => `- ${s.time}: ${s.voiceover} | Visual: ${s.visual} | Text: ${s.onScreenText} | Edit: ${s.editing} | SFX: ${s.sfx}`).join('\n')}\n\n## Caption\n${d.caption}\n\n${tags}\n`))), notes),
      h('div.card.stack', h('h3', 'Scene by scene'), h('div.scroll', h('table.plain', h('tr', ['Time', 'Voiceover', 'Visual', 'On-screen text', 'Editing', 'Sound'].map((x) => h('th', x))), scenes.map((s) => h('tr', [s.time, s.voiceover, s.visual, s.onScreenText, s.editing, s.sfx].map((x) => h('td', x || ''))))))),
      h('div.card.stack', h('h3', d.title || 'Title'), h('p', d.caption || ''), h('p.muted', tags), h('div.row', button('Copy title, caption and tags', () => copy(`${d.title}\n\n${d.caption}\n\n${tags}`), '.small'))));
  }
  async function loadHistory() {
    const rows = await api('/api/data/scripts');
    history.replaceChildren(...rows.slice(0, 8).map((r) => h('button.badge', { type: 'button', onclick: () => show(r) }, r.topic.slice(0, 40))));
  }
  await loadHistory();
  return h('div.stack', head('Viral Script Studio', 'Hooks, structure and an honest editor. “Viral” is the goal, never a guarantee.'),
    need(state.status.models.some((m) => m.ready), 'An AI model', 'ANTHROPIC_API_KEY or GEMINI_API_KEY'),
    h('div.card.stack', field('Topic', f.topic), h('div.grid', field('Mode', f.mode), field('Niche', f.niche), field('Target audience', f.audience), field('Platform', f.platform), field('Duration', f.duration), field('Language', f.language), field('Tone', f.tone), field('Format', f.format)),
      button('Write script', async () => {
        const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
        show(await api('/api/script', { body: { ...body, provider: state.model } }));
        loadHistory();
      }, '.primary')),
    history, out);
}
