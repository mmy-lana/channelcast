# Channelcast

A real-time public channel chat application built with Vue 3, Supabase Realtime, and Tailwind CSS v4. Dark, dense, keyboard-first — the simplified dark aesthetic of Discord and Slack.

- Repository: `mmy-lana/channelcast`
- Deployment: https://channelcast-roan.vercel.app — **degraded, see "Deployment status" below**

## Deployment status (read this first)

Two things about the hosted deployment are worth stating plainly rather than implying:

1. **The Supabase project this app was built against no longer resolves.** `fkqjvccuyfyaikyrlnnh.supabase.co` fails DNS, so authentication, realtime, and every data call against the remote backend are dead. The app therefore booted to a screen where the primary action could not succeed.
2. **The Vercel deployment serves `/` only.** `GET /` returns 200; `GET /auth` and `GET /channels/general` return 404 because the SPA rewrite has not been deployed yet. `vercel.json` (checked in, rewrite `/.*` → `/index.html`) fixes this on the next deployment.

Neither is papered over in code. Instead of pretending the backend is up, the app **detects the outage at boot and runs on a local demo backend** so the product can still be exercised — see "Local demo mode".

## Local demo mode

`src/lib/supabaseClient.ts` resolves a backend mode during bootstrap (`resolveBackendMode()`), before the app mounts:

| Probe result | Mode | Behaviour |
| --- | --- | --- |
| No `VITE_SUPABASE_URL` / key | `unconfigured` | Auth screen renders, remote calls are inert |
| `GET {url}/auth/v1/health` answers (any status) | `remote` | Normal Supabase path |
| Probe throws (DNS, TLS, timeout after 2.5 s) | `local-demo` | `src/lib/localBackend.ts` serves the app |

The demo backend implements the slice of the Supabase client surface the app actually uses — `from().select/insert/update/delete/eq/lt/order/limit/single/maybeSingle`, embedded `author`/`reactions` selects, `rpc('toggle_reaction')`, `auth.*`, and `channel().on('postgres_changes' | 'broadcast')…subscribe()` — so the composables are unchanged. It seeds three channels, three people, six messages and three reactions, persists to `localStorage` (`channelcast:demo:*`), and syncs across tabs of the same browser over `BroadcastChannel`.

It is a **stand-in, not a backend**:

- There is **no Row Level Security and no authorization** in demo mode — every write is accepted locally.
- Data lives in one browser profile. Nothing is shared between people or devices.
- `client_nonce` uniqueness and `toggle_reaction` are re-implemented in TypeScript, so they prove the *client* contract, not the Postgres one.
- A permanent `role="status"` strip ("Local demo mode…") is rendered above the app for as long as this mode is active. It cannot be dismissed, because hiding it would make the app look connected when it is not.
- One `net::ERR_NAME_NOT_RESOLVED` line appears in the browser console per tab session: that is the boot probe failing against the dead host. It is expected, and it is the reason the banner is shown. A failed probe is cached in `sessionStorage` for 60 s so in-app navigation does not repeat it.

To use the real backend again, point the environment at a live Supabase project (section 2 below) and complete the migration and anonymous-sign-in steps. The demo backend is then never constructed.

---

## Architectural Highlights

- Real-Time Replication: message and reaction synchronization over Supabase Realtime WebSocket publications with PostgreSQL `REPLICA IDENTITY FULL`. Sub-50 ms sync is the design target for clients in the same region as the project; actual latency is network-dependent and is not benchmarked in this repository (see "Claim verification notes").
- Idempotent Message Delivery: optimistic client updates paired with a client-generated nonce (`client_nonce`) so a retried send cannot double-post; the duplicate is rejected by the unique index.
- Concurrency & Atomic RPCs: reaction toggling runs through the atomic `toggle_reaction` stored procedure, not read-modify-write from the client.
- Dual Authentication: zero-friction anonymous guest access (`guest_{nickname}#{id}`) alongside email sign-in, with profile hydration handled by the `handle_new_user()` trigger plus a client-side repair path.
- Defense-in-Depth RLS: every table enforces Row Level Security; guest accounts cannot create or mutate channels. (Not enforced in local demo mode — see above.)
- Accessibility: 0 axe-core violations (WCAG 2.0/2.1 A + AA) on the auth and chat screens at 1440×900 and 390×844; all foreground/background pairs pass 4.5:1, measured by a checked-in script.
- Documented palette: `src/assets/styles/main.css` is the single source of truth. It carries the measured contrast table next to the tokens, and `pnpm run contrast` re-measures every pair from the file itself and fails on a regression.

---

## Tech Stack

- Vue 3 (Composition API, `<script setup lang="ts">`)
- Vite 8 · Tailwind CSS v4 (`@theme` tokens, `@tailwindcss/vite`)
- Pinia 4 · Vue Router 5 with session-aware guards
- Supabase (PostgreSQL 15+, GoTrue, Realtime) — optional at runtime, see "Local demo mode"
- TypeScript 5.9, strict
- Vitest 4 (unit) + Playwright (end-to-end)
- pnpm

---

## Data Schema & Threat Model

### PostgreSQL tables

- `public.profiles` — synchronized from `auth.users` by the security-definer trigger `handle_new_user()`; holds username, display name, avatar, status.
- `public.channels` — public channels (`#general`, `#technology`, `#random`), protected by RLS.
- `public.messages` — message body, `client_nonce`, and a denormalized `reply_snapshot` so a deleted parent message does not break the thread view.
- `public.reactions` — unique on `(message_id, user_id, reaction_code)`.

### Database security controls

1. Search-path isolation: security-definer functions and triggers declare `set search_path = public, pg_temp`.
2. Field mutation locking: `prevent_message_mutation` keeps `user_id`, `channel_id` and `created_at` immutable across edits.
3. RLS check enforcement: channel inserts require `with check (auth.uid() = created_by)` and reject guest accounts.
4. Schema cache verification: migrations end with `NOTIFY pgrst, 'reload schema'` so PostgREST picks up changes.

### Moderation scope

Profanity masking (`src/utils/text.ts`) runs **entirely in the client**, at send and edit time. It is cosmetic: any client holding the publishable key can insert unmasked text directly, and the database enforces no content policy beyond the length and emptiness checks on `messages.content`. Masked text is rendered through plain interpolation, so bypassing the filter does not open an XSS hole — it only defeats the filter.

A server-side backstop exists as `supabase/migrations/20261027090000_server_side_moderation.sql` (a `BEFORE INSERT OR UPDATE` trigger applying the same dictionary server-side). It ships **unapplied** and is not part of the base schema: run it manually in the SQL editor if moderation must be enforced.

---

## Getting Started

### Prerequisites

- Node.js ≥22.12 (or ≥20.19 — matches `vite`'s engine range and `package.json` `engines`; `@supabase/supabase-js` wants ≥22)
- pnpm 10+

A Supabase project is **only** needed for the real backend. Without one the app runs in local demo mode.

### 1. Install

```bash
git clone https://github.com/mmy-lana/channelcast.git
cd channelcast
pnpm install
```

### 2. Environment (optional — real backend)

```bash
# .env.local
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

Omit both and the app boots straight into local demo mode with a visible banner.

### 3. Database migration (real backend only)

1. Supabase Dashboard → **SQL Editor**.
2. Run `supabase/migrations/20260918084349_initial_schema.sql`.
3. **Authentication → Sign In / Up → Anonymous sign-ins → Enabled**.
4. Optional: run `supabase/migrations/20261027090000_server_side_moderation.sql`.

### 4. Run

```bash
pnpm dev      # http://localhost:5173
```

---

## Build, test, quality gates

```bash
pnpm build        # vue-tsc -b && vite build
pnpm preview      # serve the production bundle
pnpm test         # Vitest, 47 unit tests
pnpm test:e2e     # Playwright, 4 smoke tests against the production build
pnpm run contrast # re-measure every palette pair declared in main.css
pnpm audit        # dependency advisories (currently 0)
```

Current build: `index.html` 2.35 kB, CSS 37.94 kB (7.72 kB gzip), JS 428.83 kB (126.37 kB gzip).

The end-to-end suite drives the local demo backend, which needs no network and no credentials, so the guest journey (`/auth` → nickname → channel → post a message) is a deterministic test rather than a manual checklist.

### Deployment

`vercel.json` rewrites every path to `index.html` (SPA deep links). Vercel auto-detects the Vite build; no extra configuration is required. Until that rewrite is deployed, only `/` resolves — deep links 404 at the edge, which is a deployment gap, not an app bug.

---

## Project structure

```
src/
|-- assets/styles/         # design tokens (`@theme`) + measured contrast table
|-- components/
|   |-- compound/          # MessageItem, MessageInputBox, DemoModeNotice, …
|   |-- domain/            # channel layout panes, sidebar, member list, headers
|   |-- ui/                # primitives (Button, Input, Dialog, Badge, Avatar, Textarea)
|-- composables/           # useAuth, useChatMessages, usePresence, useChannels
|-- layouts/               # responsive multi-column shell (ChatLayout)
|-- lib/                   # supabaseClient (mode resolution), localBackend, errors
|-- router/                # routes + session guards
|-- types/                 # database and domain types
|-- utils/                 # nonce generation, formatting, profanity masking
`-- views/                 # AuthView, ChannelChatView
scripts/contrast.mjs       # palette gate
tests/unit/                # Vitest specs (incl. the demo backend contract)
tests/e2e/                 # Playwright smoke + guest journey
```

---

## Claim verification notes

Design targets are labelled as targets; everything below is measured in this repository.

- **Sub-50 ms sync** is a target, not a measurement. To measure it: two browser sessions on one channel, timestamp a `messages` insert in one with `performance.now()` and the corresponding realtime `INSERT` in the other. Requires a live backend; no benchmark ships here.
- **Contrast**: `pnpm run contrast` parses the `--color-chat-*` tokens out of `main.css` and prints measured ratios. Slowest pairs today: `secondary #a8adba` on `elevated #383a40` 4.54:1, `muted #a9aeb9` 4.59:1, `danger-text #ff8f92` on its tint 4.66:1, `brand #4a55d6` with white 5.90:1, `border-focus #8f98ff` on `canvas` 4.88:1 (UI, 3:1 floor). The script exits non-zero on any regression.
- **Touch targets**: `BaseButton` enforces `min-h-11 min-w-11` (44 px); the password visibility toggle is 44×44; auth mode tabs and footer buttons are 44 px tall. A probe walks every button, link, input and `[role=button]` on `/auth` and the chat screen at 1440×900 and 390×844 and asserts nothing falls below 24×24 (WCAG 2.2 SC 2.5.8), with inline prose links exempt.
- **Accessibility**: axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) reports 0 violations on `/auth` and the chat screen at both widths. Landmarks, a single `main`, `role="status"` announcements for connection state and incoming messages, and 2 px focus rings are all in place.
- **Viewport coverage**: 390×844 and 1440×900 are measured automatically; the intermediate band and physical-keyboard behaviour are not, and remain a manual check.
- **Moderation**: client-side and cosmetic (see "Moderation scope"). Verify by inserting a masked payload through PostgREST directly with the publishable key: it is stored unmasked unless the optional backstop migration has been applied.
- **Dependency advisories**: `pnpm audit` reports 0. `source-map-js` is pinned to `^1.2.4` through `pnpm-workspace.yaml` `overrides` because `@tailwindcss/node` still resolves the vulnerable `1.2.1`.

---

## License

MIT — see `LICENSE`.
