import { readFileSync } from 'node:fs';

for (const f of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(new URL('../' + f, import.meta.url), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  } catch { /* file is optional */ }
}

const e = process.env;
const trim = (u) => (u || '').replace(/\/+$/, '');
export const config = {
  port: Number(e.PORT || 3000),
  appUrl: trim(e.APP_URL || `http://localhost:${e.PORT || 3000}`),
  supabaseUrl: trim(e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL),
  supabaseKey: e.SUPABASE_ANON_KEY || e.NEXT_PUBLIC_SUPABASE_ANON_KEY || e.SUPABASE_PUBLISHABLE_KEY || e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',
  anthropic: { key: e.ANTHROPIC_API_KEY, model: e.CLAUDE_MODEL || 'claude-sonnet-5-6', base: trim(e.ANTHROPIC_BASE_URL || 'https://api.anthropic.com') },
  gemini: {
    key: e.GEMINI_API_KEY, model: e.GEMINI_MODEL || 'gemini-3.8-flash',
    imageModel: e.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-2.1',
    videoModel: e.GEMINI_VIDEO_MODEL || 'gemini-omni-1.1-flash',
    base: trim(e.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'),
  },
  compat: { key: e.COMPAT_API_KEY, model: e.COMPAT_MODEL, base: trim(e.COMPAT_BASE_URL), label: e.COMPAT_LABEL || 'Compatible model' },
  tavily: { key: e.TAVILY_API_KEY, base: trim(e.TAVILY_BASE_URL || 'https://api.tavily.com') },
  youtube: { key: e.YOUTUBE_API_KEY, base: trim(e.YOUTUBE_BASE_URL || 'https://www.googleapis.com/youtube/v3') },
  trendsBase: trim(e.GOOGLE_TRENDS_BASE_URL || 'https://trends.google.com'),
  rateLimit: Number(e.RATE_LIMIT_PER_MIN || 30),
};

// Billing-ready plan configuration. No payments are processed; limits are null (none) by default.
export const plans = {
  free: { name: 'Free', monthlyLimits: { chat: null, image: null, video: null, research: null } },
  pro: { name: 'Pro', monthlyLimits: { chat: null, image: null, video: null, research: null } },
};
