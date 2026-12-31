import { state, h, go, api, toast, button, select, empty } from './core.js';
import { landing, authPage, reset, onboarding } from './views/auth.js';
import { dashboard, settings } from './views/home.js';
import { chat } from './views/chat.js';
import { trends, scripts } from './views/content.js';
import { imageStudio, videoStudio, research } from './views/studio.js';
import { code } from './views/code.js';

const NAV = [
  ['/dashboard', '⌂', 'Home'], ['/chat', '✦', 'Chat'], ['/trends', '↗', 'Trend Radar'], ['/scripts', '✎', 'Script Studio'],
  ['/image', '◩', 'Image Studio'], ['/video', '▶', 'Video Studio'], ['/research', '◎', 'Research'], ['/code', '⌘', 'Build'], ['/settings', '⚙', 'Settings'],
];
const ACCENTS = { '/chat': '#8b5cf6', '/trends': '#f97316', '/scripts': '#ec4899', '/image': '#14b8a6', '/video': '#ef4444', '/research': '#38bdf8', '/code': '#22c55e' };
const VIEWS = { '/dashboard': dashboard, '/chat': chat, '/trends': trends, '/scripts': scripts, '/image': imageStudio, '/video': videoStudio, '/research': research, '/code': code, '/settings': settings, '/onboarding': onboarding };
const root = document.querySelector('#app');
let cleanups = [];
let renderId = 0;

async function loadMe() {
  if (state.demo) return (state.me = { name: 'Demo user', email: 'demo (not signed in)', profile: null });
  if (!state.status.supabase) return (state.me = null);
  try { state.me = await api('/api/me'); } catch { state.me = null; }
}

async function render() {
  const id = ++renderId;
  cleanups.splice(0).forEach((f) => f());
  const path = location.pathname;
  if (path === '/') return root.replaceChildren(landing());
  if (path === '/login' || path === '/signup' || path === '/forgot') {
    const err = new URLSearchParams(location.search).get('error');
    return root.replaceChildren(authPage(path.slice(1), err));
  }
  if (!state.me) await loadMe();
  if (id !== renderId) return;
  if (!state.me) return go('/login'); // protected routes (the server enforces this too)
  if (path === '/reset') return root.replaceChildren(reset());
  const view = VIEWS[path];
  if (!view) return go('/dashboard');

  const page = h('main.page');
  page.style.setProperty('--accent', ACCENTS[path] || '#8b5cf6');
  root.replaceChildren(shell(path, page));
  const ctx = { onCleanup: (f) => cleanups.push(f), alive: () => id === renderId };
  page.append(h('div.stack', h('div.skeleton'), h('div.skeleton')));
  try {
    const node = await view(ctx);
    if (id === renderId) page.replaceChildren(node);
  } catch (err) {
    if (id === renderId) page.replaceChildren(h('div.stack', empty(err.message), button('Try again', render)));
  }
}

function shell(path, page) {
  const link = ([to, icon, label]) => h('a', { href: to, class: to === path ? 'on' : '', title: label }, h('span.ico', icon), h('span.lbl', label));
  const side = h('nav.side', { 'aria-label': 'Main' }, h('a.brand', { href: '/dashboard' }, h('img', { src: '/logo.svg', width: 26, alt: '' }), h('span.lbl', 'NEXORA')), NAV.map(link));
  const scrim = h('div.scrim', { onclick: () => toggle(false) });
  const toggle = (open) => { side.classList.toggle('open', open); scrim.classList.toggle('open', open); };
  side.addEventListener('click', (e) => { if (e.target.closest('a')) toggle(false); });

  const grid = h('div.shell', { class: localStorageGet('nx-collapsed') ? 'collapsed' : '' });
  const models = [['auto', 'Auto model'], ...state.status.models.map((m) => [m.id, m.label + (m.ready ? '' : ' (off)')])];
  const search = h('input', { type: 'search', placeholder: 'Search or ask… (Ctrl K)', 'aria-label': 'Command bar', list: 'commands', onkeydown: (e) => {
    if (e.key !== 'Enter' || !search.value.trim()) return;
    const q = search.value.trim();
    const hit = NAV.find((n) => n[2].toLowerCase() === q.toLowerCase());
    if (hit) return go(hit[0]);
    sessionStorage.setItem('nx-prompt', q);
    search.value = '';
    go('/chat');
  } });
  const pop = h('div.pop', { hidden: true });
  const bell = h('button.btn.small', { type: 'button', 'aria-label': 'Notifications', onclick: async () => {
    pop.hidden = !pop.hidden;
    if (pop.hidden) return;
    try {
      const rows = await api('/api/data/notifications');
      pop.replaceChildren(h('h3', 'Notifications'), ...(rows.length ? rows.slice(0, 20).map((n) => h('a', { href: n.link || '/dashboard' }, `${n.is_read ? '' : '● '}${n.message}`)) : [h('p.muted', 'Nothing yet.')]));
      rows.filter((n) => !n.is_read).slice(0, 20).forEach((n) => api(`/api/data/notifications/${n.id}`, { method: 'PATCH', body: { is_read: true } }).catch(() => {}));
    } catch (e) { toast(e.message, true); }
  } }, '🔔');

  const top = h('header.top',
    h('button.btn.small.menu-btn', { type: 'button', 'aria-label': 'Open menu', onclick: () => toggle(true) }, '☰'),
    h('button.btn.small.collapse-btn', { type: 'button', 'aria-label': 'Collapse sidebar', onclick: () => {
      grid.classList.toggle('collapsed');
      try { localStorage.setItem('nx-collapsed', grid.classList.contains('collapsed') ? '1' : ''); } catch {}
    } }, '⇤'),
    search, h('datalist', { id: 'commands' }, NAV.map((n) => h('option', { value: n[2] }))), h('span.spacer'),
    select(models, state.model, { 'aria-label': 'AI model', onchange: (e) => { state.model = e.target.value; } }),
    bell, h('a.btn.small.hide-sm', { href: '/settings', title: state.me.email }, state.me.name.slice(0, 16)));

  grid.append(side, h('div', { style: 'min-width:0' },
    state.demo && h('div.banner', 'DEMO MODE — simulated data only. No AI output here is real.'), top, pop, page),
    scrim, h('nav.bottom', { 'aria-label': 'Quick' }, [NAV[0], NAV[1], NAV[2], NAV[3], NAV[6]].map(link)));
  return grid;
}
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }

addEventListener('popstate', render);
addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || a.pathname.startsWith('/auth/') || a.pathname.startsWith('/api/')) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); document.querySelector('.top input')?.focus(); }
});

fetch('/api/status').then((r) => r.json()).then((s) => { state.status = s; render(); })
  .catch(() => root.replaceChildren(empty('Cannot reach the NEXORA server.')));
