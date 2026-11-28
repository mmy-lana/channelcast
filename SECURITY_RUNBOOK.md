# Security / Operations Runbook — Console-Only Remediation Steps

> Scope: operational steps for remediation batch BATCH-01 (findings BUG-001,
> INFRA-001, INFRA-002) that require external consoles (Supabase Dashboard,
> Vercel Dashboard/CLI) or credentials not present in this repository.
> **None of these steps have been executed from the code checkout; they must be
> performed by an operator and re-verified against the live deployment.**

## INFRA-001 — Restore backend reachability (blocking)

The configured Supabase host `fkqjvccuyfyaikyrlnnh.supabase.co` currently
returns DNS `NXDOMAIN` (verified against 8.8.8.8), so every auth/data call
fails at runtime. The deployed bundle embeds the same dead endpoint.

Operator steps, in order:

1. **Provision or restore the Supabase project.**
   - If the original project was paused/deleted, restore it in the Supabase
     Dashboard, or create a new project (record the new project ref).
2. **Re-apply the database migration.**
   - Run `supabase/migrations/20260918084349_initial_schema.sql` via the
     Supabase SQL editor (or `supabase db push` with CLI access).
3. **Enable anonymous sign-ins.**
   - Dashboard → Authentication → Providers → Anonymous → Enable.
4. **Re-point environment values (never commit these).**
   - Locally: update `.env.local` (gitignored):
     - `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
     - `VITE_SUPABASE_ANON_KEY=<anon key from Dashboard → Settings → API>`
   - On Vercel: Project → Settings → Environment Variables — replace the same
     two variables, then redeploy (see below).
5. **Redeploy** the frontend so the new values are baked into the bundle.
6. **Verify:**
   - `curl https://<project-ref>.supabase.co/auth/v1/health` → 200.
   - Guest sign-in succeeds and a message round-trips across two browser
     sessions on the live deployment.

## BUG-001 / INFRA-002 — Deploy the rewrite + cache config

`vercel.json` in this repository adds the SPA rewrite (`/(.*) → /index.html`,
fixing hard 404s on deep links) and immutable caching for hashed `/assets/*`.
Vercel applies `rewrites` after the filesystem, so existing static assets keep
being served directly.

Operator steps:

1. Merge/push the branch containing `vercel.json` to the connected Git remote
   (or run `vercel deploy` from the project root with CLI access).
2. Ensure the Vercel project's build settings match the repo (framework preset:
   Vite; build: `pnpm build`; output: `dist`).
3. **Verify after deploy:**
   - `curl -sD - https://channelcast-roan.vercel.app/auth` → 200,
     `content-type: text/html` (SPA shell), not a platform 404.
   - Same for `/channels/general` and an unknown path (e.g. `/foo`).
   - `curl -sI https://channelcast-roan.vercel.app/assets/<fingerprinted>.js`
     → `cache-control: public, max-age=31536000, immutable`.
   - Root `/` still serves the shell and assets still 200 with correct
     content types.

## Release-gate recommendation (from INFRA-001)

Treat backend liveness as a release gate: add an uptime/health check on
`/auth/v1/health` of the Supabase project and block promotion when it fails.
