import { state, h, go, api, button, head, empty, toast } from '../core.js';
import { profileForm } from './auth.js';

export async function dashboard() {
  const lists = [
    ['Recent conversations', 'conversations', '/chat', (r) => r.title], ['Saved trends', 'saved_trends', '/trends', (r) => r.topic],
    ['Saved research', 'research_history', '/research', (r) => r.query], ['Recent scripts', 'scripts', '/scripts', (r) => r.topic],
    ['Recent images', 'generated_images', '/image', (r) => r.prompt], ['Recent videos', 'generated_videos', '/video', (r) => r.prompt],
    ['Recent projects', 'projects', '/code', (r) => r.name],
  ];
  const data = await Promise.all(lists.map(([, t]) => api('/api/data/' + t)));
  const quick = [['/chat', 'Chat'], ['/trends', 'Find trends'], ['/scripts', 'Write a script'], ['/image', 'Make an image'], ['/video', 'Make a video'], ['/research', 'Research'], ['/code', 'Build']];
  const s = state.status;
  const chips = [...s.models.map((m) => [m.label, m.ready]), ['Web search', s.search], ['YouTube', s.youtube], ['Image', s.image.ready], ['Video', s.video.ready]];
  return h('div.stack', head(`Welcome, ${state.me.name}`, 'What are we making today?'),
    h('div.row', quick.map(([to, l]) => h('a.btn', { href: to }, l))),
    h('div.row', chips.map(([l, ok]) => h('span.badge.' + (ok ? 'ok' : 'off'), `${ok ? '●' : '○'} ${l}: ${ok ? 'configured' : 'not connected'}`))),
    !state.me.profile && h('div.notice', 'Set up a creator profile for better trends and scripts. ', h('a', { href: '/onboarding' }, 'Start')),
    h('div.grid', lists.map(([title, , to, label], i) => h('section.card.stack', h('h3', title),
      data[i].length ? data[i].filter((r) => r.mode !== 'code').slice(0, 4).map((r) => h('a.small', { href: to }, String(label(r)).slice(0, 70))) : h('p.muted.small', 'Nothing here yet.')))));
}

export async function settings() {
  const [profiles, usage] = await Promise.all([api('/api/data/creator_profiles'), api('/api/usage')]);
  const reload = () => go('/settings');
  const counts = {};
  for (const r of usage.rows) counts[`${r.kind} · ${r.provider || ''}`] = (counts[`${r.kind} · ${r.provider || ''}`] || 0) + 1;
  return h('div.stack', head('Settings', state.me.email),
    h('h3', 'Creator profiles'),
    h('div.grid', profiles.map((p) => h('div.card.stack', h('div.row.between', h('h3', p.name), p.is_active && h('span.badge.ok', 'active')), h('p.muted.small', [p.niche, p.platform, p.language].filter(Boolean).join(' · ')),
      h('div.row', !p.is_active && button('Use', async () => { await api('/api/data/creator_profiles/' + p.id, { method: 'PATCH', body: { is_active: true } }); state.me = null; reload(); }, '.small'),
        button('Delete', async () => { if (!confirm('Delete this profile?')) return; await api('/api/data/creator_profiles/' + p.id, { method: 'DELETE' }); state.me = null; reload(); }, '.small'))))),
    h('h3', 'New profile'), profileForm(null, reload),
    h('h3', 'Plan and usage (last 30 days)'),
    h('div.card.stack', h('p', `Current plan: ${usage.plans[usage.plan]?.name || usage.plan}. Payments are not set up, so nothing is charged. Provider quotas still apply.`),
      Object.keys(counts).length ? h('table.plain', Object.entries(counts).map(([k, v]) => h('tr', h('td', k), h('td', String(v))))) : empty('No usage yet.')),
    button('Log out', async () => {
      if (!state.demo) await api('/api/auth/logout', { method: 'POST' });
      state.me = null; state.demo = false; toast('Logged out'); go('/');
    }));
}
