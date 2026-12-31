// UI preview only. Nothing here calls an AI or the server; everything is labelled SIMULATED.
const now = () => new Date().toISOString();
const tables = {
  conversations: [{ id: 'd1', title: '[Demo] Reel ideas for a food page', mode: 'chat', created_at: now() }],
  saved_trends: [], research_history: [], generated_images: [], generated_videos: [], scripts: [], notifications: [], creator_profiles: [], projects: [],
};
const no = () => { throw new Error('Demo mode cannot generate real output. Connect Supabase and provider keys.'); };

export function demoApi(path, method, body) {
  const [p] = path.split('?');
  const m = p.match(/^\/api\/data\/(\w+)(?:\/(.+))?$/);
  if (m) {
    const [, t, id] = m;
    if (method === 'GET') return Promise.resolve(id ? tables[t].filter((r) => r.id === id) : tables[t]);
    if (method === 'DELETE') { tables[t] = tables[t].filter((r) => r.id !== id); return Promise.resolve({ ok: true }); }
    const row = id ? Object.assign(tables[t].find((r) => r.id === id) || {}, body) : { id: 'd' + Math.random().toString(36).slice(2), created_at: now(), ...body };
    if (!id) tables[t].unshift(row);
    return Promise.resolve(row);
  }
  if (p === '/api/messages') return Promise.resolve([{ role: 'user', content: 'Give me reel ideas' }, { role: 'assistant', model: 'demo', content: '**SIMULATED:** this is where a real model answer appears.' }]);
  if (p === '/api/usage') return Promise.resolve({ plan: 'free', plans: { free: { name: 'Free' }, pro: { name: 'Pro' } }, rows: [] });
  if (p === '/api/trends') return Promise.resolve({ sources: [{ name: 'SIMULATED', ok: true }], items: [{ source: 'SIMULATED', title: 'Example topic (not a real trend)', indicator: null, date: null, url: null, context: 'Placeholder card for layout preview.' }] });
  return Promise.resolve().then(no);
}
export async function demoChat(body, on) {
  on({ conversationId: 'd1' });
  for (const id of body.providers) on({ provider: id, delta: '**SIMULATED:** demo mode does not contact any AI model.' });
  on({ done: true });
}
