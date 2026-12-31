# NEXORA AI

One workspace for chat, trend discovery, scripts, images, video, research and code.

## Run (Node 20+, no `npm install` needed)
Windows: double-click `start.bat`. Mac/Linux: `sh start.sh`. Or:
```
cp .env.example .env.local    # fill in keys
npm start                     # http://localhost:3000
```
Without keys the app still opens; use "Preview the interface" (demo, simulated data).

## Setup
1. **Supabase** (required): create a project, run `supabase/schema.sql` in the SQL Editor, copy the Project URL and anon/publishable key into `.env.local`.
2. Supabase > Authentication > URL Configuration: Site URL `http://localhost:3000`, redirect URL `http://localhost:3000/auth/callback**`. Keep "Confirm email" on.
3. **Google login**: create an OAuth client in Google Cloud (redirect URI = the callback URL shown by Supabase), then enable Google under Authentication > Providers. Apple and X work the same way; their buttons switch on automatically once enabled.

| Feature | Variable | Where to get it |
|---|---|---|
| Accounts, database, files | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | supabase.com |
| Claude | `ANTHROPIC_API_KEY` | console.anthropic.com |
| Gemini chat, images, video | `GEMINI_API_KEY` | aistudio.google.com |
| Research, news | `TAVILY_API_KEY` | tavily.com |
| YouTube trends | `YOUTUBE_API_KEY` | Google Cloud, YouTube Data API v3 |
| Google Trends | none | public RSS feed |
| Other model (optional) | `COMPAT_*` | any OpenAI-compatible API |

Model names are environment variables, so update them when providers retire models.
No Supabase service-role key is used.

## Deploy
Use a long-running Node host (Render, Railway, Fly, a VPS). Set `APP_URL` to the public https address and update the Supabase URLs.
Serverless hosting such as Vercel functions is **not** suitable as written: image/video jobs run in the background after the response.

## Structure
`server.js` HTTP server · `lib/api.js` routes · `lib/providers.js` AI/search providers · `lib/supabase.js` auth, database, storage ·
`public/js/views/` screens · `supabase/schema.sql` tables + Row Level Security · `test/`

## Tests
`npm test` (unit) · `python3 test/e2e.py` (browser, needs Playwright; uses `test/mock.js`, no real keys) ·
RLS: load `test/supabase-stub.sql`, `supabase/schema.sql`, `test/rls.sql` into an empty Postgres.

## Known limits
- Tested against mock services only; real provider and Supabase calls still need a first live run.
- Stack differs from the brief: plain Node + JavaScript instead of Next.js, TypeScript, Tailwind, Framer Motion and Lucide.
- Rate limiting is in memory (single server). A restart loses running image/video jobs.
- Plans are configured in `lib/config.js`; no payments are implemented.
- Trends: no social platforms beyond YouTube; Google Trends has no category filter.
- Build previews HTML/CSS/JS only.
