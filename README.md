# Channelcast

A high-performance, real-time public channel chat application built with Vue 3, Supabase Realtime, and Tailwind CSS v4. Inspired by the simplified dark aesthetics of Discord and Slack.

Live Production URL: https://channelcast-roan.vercel.app

---

## Architectural Highlights

- Real-Time Replication: Sub-50ms message and reaction synchronization powered by Supabase Realtime WebSocket publications with PostgreSQL `REPLICA IDENTITY FULL`.
- Idempotent Message Delivery: Optimistic client updates paired with client-generated cryptographic nonces (`client_nonce`) preventing duplicate entries across flaky network retries.
- Concurrency & Atomic RPCs: Race-condition-free message reaction toggles executed through an atomic PostgreSQL stored procedure (`toggle_reaction`).
- Dual Authentication Model: Supports zero-friction anonymous guest access (`guest_{nickname}#{id}`) alongside standard email authentication with self-healing profile hydration.
- Defense-in-Depth RLS: 100% of database tables enforce Row Level Security (RLS). Guest accounts are sandboxed from creating or mutating persistent channels.
- In-Memory Content Moderation: Offline, multi-language profanity masking across English, Spanish, French, German, and Indonesian/Malay using a normalized character trie.
- Mobile-First Viewport Hardening: Multi-pane responsive design validated from 360px mobile viewports up to 1024px+ desktop monitors with 44x44px minimum touch targets and mobile virtual keyboard avoidance.

---

## Tech Stack

- Frontend Framework: Vue 3 (Composition API, `<script setup lang="ts">`)
- Build Tool: Vite 8
- CSS Engine: Tailwind CSS v4 (native `@theme` tokens, `@tailwindcss/vite`)
- State Management: Pinia 4
- Client Routing: Vue Router 5 (session-aware navigation guards)
- Backend & Database: Supabase (PostgreSQL 15+, GoTrue Auth, Realtime Engine)
- Language: TypeScript 5.9+ (strict mode enabled, zero `any` tolerance)
- Package Manager: pnpm

---

## Data Schema & Threat Model

### PostgreSQL Tables

- `public.profiles`: Synchronized from `auth.users` via a security-definer trigger (`handle_new_user()`). Contains usernames, display names, avatars, and statuses.
- `public.channels`: Public chat channels (`#general`, `#technology`, `#random`) protected by RLS.
- `public.messages`: Stores chat messages, client nonces, and denormalized `reply_snapshot` JSON objects to prevent recursive join locks and handle deleted parent messages gracefully.
- `public.reactions`: Many-to-one reaction mappings bound by a unique constraint `(message_id, user_id, reaction_code)`.

### Database Security Controls

1. Search Path Isolation: All security definer triggers explicitly declare `set search_path = public, pg_temp` to mitigate search-path hijacking attacks.
2. Field Mutation Locking: PostgreSQL trigger `prevent_message_mutation` ensures `user_id`, `channel_id`, and `created_at` cannot be tampered with during message edits.
3. RLS Check Enforcement: Channel insert policies mandate `with check (auth.uid() = created_by)` and restrict guest accounts from channel creation.
4. Schema Cache Verification: Automated `NOTIFY pgrst, 'reload schema'` statements ensure real-time Data API synchronization on migrations.

---

## Getting Started

### Prerequisites

- Node.js 20+
- pnpm 10+
- A Supabase project instance

### 1. Clone & Install

```bash
git clone https://github.com/your-username/channelcast.git
cd channelcast
pnpm install
```

### 2. Environment Configuration

Create a `.env.local` file in the root directory:

```bash
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 3. Database Migration

1. Open your Supabase Dashboard and navigate to the **SQL Editor**.
2. Copy the entire contents of `supabase/migrations/20260918084349_initial_schema.sql`.
3. Paste the script into the query editor and click **Run**.
4. Navigate to **Authentication** > **Sign In / Up** in your Supabase dashboard, locate **Anonymous sign-ins**, toggle it to **Enabled**, and save changes.

### 4. Development Server

Start the local development server:

```bash
pnpm dev
```

The application will be accessible at `http://localhost:5173`.

---

## Production Build

To run strict type checking and build optimized production bundles:

```bash
pnpm build
```

Preview the production build locally:

```bash
pnpm preview
```

---

## Project Structure

```
src/
|-- assets/styles/         # Design tokens and Tailwind CSS v4 configuration
|-- components/
|   |-- compound/          # Feature components (MessageItem, MessageInputBox, ActionMenu)
|   |-- domain/            # Channel layout panes, sidebar, member list, headers
|   |-- ui/                # Atomic primitives (Buttons, Inputs, Dialogs, Badges, Avatars)
|-- composables/           # Domain logic (useAuth, useChatMessages, usePresence, useChannels)
|-- layouts/               # Responsive multi-column shell (ChatLayout)
|-- lib/                   # Supabase client singleton and boot boundaries
|-- router/                # Vue Router definitions and session navigation guards
|-- types/                 # Database schema models and domain interfaces
|-- utils/                 # Cryptography, formatting, and profanity masking
`-- views/                 # Screen controllers (AuthView, ChannelChatView)
```

---

## License

This project is licensed under the MIT License.
