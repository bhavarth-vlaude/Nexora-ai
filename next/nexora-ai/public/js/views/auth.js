import { state, h, go, api, toast, button, field, select, busy } from '../core.js';

const hero = (...kids) => h('div.hero',
  Array.from({ length: 22 }, (_, i) => h('i.particle', { style: `left:${(i * 47) % 100}%;top:${(i * 29) % 100}%;animation-delay:-${i % 9}s` })),
  h('div.hero-in', h('img.hero-logo', { src: '/logo.svg', alt: 'NEXORA AI' }), kids));

function oauthButtons() {
  return [['google', 'Google'], ['apple', 'Apple'], ['x', 'X']].map(([id, name]) => {
    const on = state.status.oauth.includes(id);
    return h('button.btn', { type: 'button', disabled: !on, title: on ? '' : `${name} sign-in is not enabled in Supabase yet`, onclick: () => { location.href = `/auth/oauth/${id}`; } },
      `Continue with ${name}`, !on && h('span.badge', 'not set up'));
  });
}
const demoButton = () => h('button.btn.small', { type: 'button', onclick: () => { state.demo = true; state.me = null; go('/dashboard'); } }, 'Preview the interface (demo, simulated data)');
const notReady = () => !state.status.supabase && h('div.notice', 'Accounts are not connected yet. Add SUPABASE_URL and SUPABASE_ANON_KEY, run supabase/schema.sql, then restart.');

export function landing() {
  return hero(h('p.muted.small', 'NEXORA AI'), h('h1', 'Meet your new intelligence.'), h('p.muted', 'Research. Create. Imagine. Build. All in one place.'),
    oauthButtons(),
    h('a.btn.primary', { href: '/signup' }, 'Sign up with email'),
    h('a.btn', { href: '/login' }, 'Log in'),
    notReady(), demoButton());
}

export function authPage(mode, error) {
  const signup = mode === 'signup', forgot = mode === 'forgot';
  const name = h('input', { autocomplete: 'name', required: true, maxLength: 80 });
  const email = h('input', { type: 'email', autocomplete: 'email', required: true });
  const pass = h('input', { type: 'password', autocomplete: signup ? 'new-password' : 'current-password', minLength: 8, maxLength: 72, required: true });
  const note = h('p.muted', { role: 'status' });
  const submit = h('button.btn.primary', { type: 'submit' }, forgot ? 'Send reset link' : signup ? 'Create account' : 'Log in');
  const form = h('form.stack', { onsubmit: (e) => {
    e.preventDefault();
    busy(submit, async () => {
      state.demo = false;
      const out = await api(`/api/auth/${mode}`, { body: { name: name.value, email: email.value, password: pass.value } });
      if (forgot) note.textContent = 'If that account exists, a reset link is on its way. Open it in this same browser.';
      else if (out.verify) note.textContent = 'Check your email and click the verification link, then log in.';
      else { state.me = null; go(signup ? '/onboarding' : '/dashboard'); }
    });
  } }, signup && field('Name', name), field('Email', email), !forgot && field('Password (8+ characters)', pass), submit, note);
  return hero(h('h2', forgot ? 'Reset your password' : signup ? 'Create your account' : 'Welcome back'),
    error && h('div.notice', error), notReady(), form,
    !forgot && oauthButtons(),
    h('p.small', !forgot && !signup && h('a', { href: '/forgot' }, 'Forgot password?  '), h('a', { href: signup ? '/login' : '/signup' }, signup ? 'Have an account? Log in' : 'Create an account'), '  ', h('a', { href: '/' }, 'Back')));
}

export function reset() {
  const pass = h('input', { type: 'password', minLength: 8, autocomplete: 'new-password' });
  return hero(h('h2', 'Choose a new password'), pass, button('Save password', async () => {
    await api('/api/auth-password', { body: { password: pass.value } });
    toast('Password updated');
    go('/dashboard');
  }, '.primary'));
}

export function profileForm(row, onSaved) {
  const f = {
    name: h('input', { value: row?.name || 'My profile', maxLength: 60 }),
    niche: h('input', { value: row?.niche || '', placeholder: 'e.g. street food, home workouts', maxLength: 200 }),
    platform: select(['YouTube Shorts', 'Instagram Reels', 'Long-form YouTube', 'Other'], row?.platform || 'Instagram Reels'),
    audience: h('input', { value: row?.audience || '', placeholder: 'e.g. college students in India', maxLength: 200 }),
    language: select(['Hinglish', 'English', 'Hindi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Spanish'], row?.language || 'Hinglish'),
    goals: h('input', { value: row?.goals || '', placeholder: 'e.g. grow followers, sell a product', maxLength: 300 }),
  };
  return h('div.stack.card', field('Profile name', f.name), field('Content niche', f.niche), field('Main platform', f.platform), field('Audience', f.audience), field('Preferred language', f.language), field('Content goals', f.goals),
    button('Save profile', async () => {
      const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
      body.is_active = true;
      await api('/api/data/creator_profiles' + (row ? '/' + row.id : ''), { method: row ? 'PATCH' : 'POST', body });
      if (state.me) state.me.profile = body;
      toast('Profile saved');
      onSaved?.();
    }, '.primary'));
}

export const onboarding = () => h('div.stack', h('h2', 'Tell NEXORA about your content'), h('p.muted', 'This personalises trends and scripts. You can change it later.'), profileForm(null, () => go('/dashboard')), h('a', { href: '/dashboard' }, 'Skip for now'));
