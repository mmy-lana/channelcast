# plan.md: Real-time Chatroom (Public Channels)

## 1. Database Infrastructure & Schema

### 1.1 PostgreSQL Schema, Triggers, RPC, and RLS

```sql
-- Extensions
create extension if not exists "pgcrypto";

-- Function: Automatic updated_at timestamp
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql;

-- Profiles table (synced from auth.users)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text not null,
  avatar_url text,
  status_message text default '',
  created_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null,
  constraint username_len check (char_length(username) >= 3 and char_length(username) <= 40),
  constraint display_name_len check (char_length(display_name) >= 1 and char_length(display_name) <= 50)
);

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Automatic profile creation on auth.users signup or guest session (search_path pinned)
create or replace function public.handle_new_user()
returns trigger as $$
declare
  raw_username text;
  raw_display_name text;
begin
  raw_username := coalesce(
    new.raw_user_meta_data->>'username',
    'guest_' || substr(new.id::text, 1, 6) || '#' || floor(1000 + random() * 9000)::text
  );
  raw_display_name := coalesce(new.raw_user_meta_data->>'display_name', raw_username);

  insert into public.profiles (id, username, display_name, avatar_url)
  values (new.id, raw_username, raw_display_name, new.raw_user_meta_data->>'avatar_url');
  return new;
end;
$$ language plpgsql security definer set search_path = public, pg_temp;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Channels table
create table public.channels (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text default '',
  topic text default '',
  is_archived boolean default false not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null,
  constraint channel_name_len check (char_length(trim(name)) >= 2 and char_length(name) <= 80),
  constraint channel_slug_len check (char_length(trim(slug)) >= 2 and char_length(slug) <= 80)
);

create trigger set_channels_updated_at
  before update on public.channels
  for each row execute function public.handle_updated_at();

-- Messages table (unique client_nonce + denormalized reply_snapshot)
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  client_nonce text not null unique,
  channel_id uuid references public.channels(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  content text not null,
  reply_to_id uuid references public.messages(id) on delete set null,
  reply_snapshot jsonb default null,
  is_edited boolean default false not null,
  created_at timestamptz default timezone('utc'::text, now()) not null,
  updated_at timestamptz default timezone('utc'::text, now()) not null,
  constraint content_not_empty check (char_length(trim(content)) > 0),
  constraint content_max_length check (char_length(content) <= 4000)
);

-- Trigger: Enforce immutable message columns on update
create or replace function public.prevent_message_mutation()
returns trigger as $$
begin
  new.user_id = old.user_id;
  new.channel_id = old.channel_id;
  new.client_nonce = old.client_nonce;
  new.reply_to_id = old.reply_to_id;
  new.reply_snapshot = old.reply_snapshot;
  new.created_at = old.created_at;
  new.is_edited = true;
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql;

create trigger lock_message_immutable_fields
  before update on public.messages
  for each row execute function public.prevent_message_mutation();

-- Reactions table
create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  reaction_code text not null,
  created_at timestamptz default timezone('utc'::text, now()) not null,
  constraint unique_user_message_reaction unique (message_id, user_id, reaction_code)
);

-- Indexes
create index idx_messages_channel_created on public.messages(channel_id, created_at desc);
create index idx_messages_nonce on public.messages(client_nonce);
create index idx_reactions_message on public.reactions(message_id);
create index idx_channels_slug on public.channels(slug);

-- Atomic Reaction Toggle RPC (Eliminates TOCTOU Race Condition)
create or replace function public.toggle_reaction(
  p_message_id uuid,
  p_reaction_code text
)
returns table(action text, reaction_id uuid) as $$
declare
  v_deleted_id uuid;
  v_inserted_id uuid;
begin
  -- Attempt atomic deletion first
  delete from public.reactions
  where message_id = p_message_id
    and user_id = auth.uid()
    and reaction_code = p_reaction_code
  returning id into v_deleted_id;

  if v_deleted_id is not null then
    return query select 'removed'::text, v_deleted_id;
    return;
  end if;

  -- If not deleted, perform conflict-safe insert
  insert into public.reactions (message_id, user_id, reaction_code)
  values (p_message_id, auth.uid(), p_reaction_code)
  on conflict (message_id, user_id, reaction_code) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null then
    return query select 'added'::text, v_inserted_id;
  else
    select id into v_inserted_id
    from public.reactions
    where message_id = p_message_id
      and user_id = auth.uid()
      and reaction_code = p_reaction_code;
    return query select 'noop'::text, v_inserted_id;
  end if;
end;
$$ language plpgsql security invoker;

-- Row Level Security Activation
alter table public.profiles enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;

-- Profiles Policies
create policy "Profiles are viewable by authenticated users"
  on public.profiles for select to authenticated using (true);
create policy "Users can insert their own profile"
  on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Channels Policies
create policy "Channels are viewable by authenticated users"
  on public.channels for select to authenticated using (true);
create policy "Authenticated users can create channels"
  on public.channels for insert to authenticated with check (auth.uid() is not null);
create policy "Channel creator can update channel"
  on public.channels for update to authenticated
  using (auth.uid() = created_by)
  with check (auth.uid() = created_by);
create policy "Channel creator can delete channel"
  on public.channels for delete to authenticated
  using (auth.uid() = created_by);

-- Messages Policies
create policy "Messages are viewable by authenticated users"
  on public.messages for select to authenticated using (true);
create policy "Authenticated users can insert messages"
  on public.messages for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update their own messages"
  on public.messages for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "Users can delete their own messages"
  on public.messages for delete to authenticated
  using (auth.uid() = user_id);

-- Reactions Policies
create policy "Reactions are viewable by authenticated users"
  on public.reactions for select to authenticated using (true);
create policy "Authenticated users can insert reactions"
  on public.reactions for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can delete their own reactions"
  on public.reactions for delete to authenticated
  using (auth.uid() = user_id);

-- Realtime Publication
alter table public.messages replica identity full;
alter table public.reactions replica identity full;

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.reactions;

-- Default public channel seeds
insert into public.channels (slug, name, description, topic)
values
  ('general', 'general', 'General community conversation', 'Welcome to Channelcast!'),
  ('technology', 'technology', 'Engineering, code, and architecture discussion', 'Tech and programming chat'),
  ('random', 'random', 'Casual discussions and off-topic topics', 'Non-work and miscellaneous conversation')
on conflict (slug) do nothing;
```

---

### 1.2 TypeScript Schema with Relational Definitions

```typescript
// src/types/database.ts
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          username: string;
          display_name: string;
          avatar_url: string | null;
          status_message: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          username: string;
          display_name: string;
          avatar_url?: string | null;
          status_message?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          username?: string;
          display_name?: string;
          avatar_url?: string | null;
          status_message?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      channels: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string;
          topic: string;
          is_archived: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          description?: string;
          topic?: string;
          is_archived?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          slug?: string;
          name?: string;
          description?: string;
          topic?: string;
          is_archived?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "channels_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          }
        ];
      };
      messages: {
        Row: {
          id: string;
          client_nonce: string;
          channel_id: string;
          user_id: string;
          content: string;
          reply_to_id: string | null;
          reply_snapshot: Json | null;
          is_edited: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          client_nonce: string;
          channel_id: string;
          user_id: string;
          content: string;
          reply_to_id?: string | null;
          reply_snapshot?: Json | null;
          is_edited?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          content?: string;
          is_edited?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_channel_id_fkey";
            columns: ["channel_id"];
            isOneToOne: false;
            referencedRelation: "channels";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          }
        ];
      };
      reactions: {
        Row: {
          id: string;
          message_id: string;
          user_id: string;
          reaction_code: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          message_id: string;
          user_id: string;
          reaction_code: string;
          created_at?: string;
        };
        Update: {
          reaction_code?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reactions_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reactions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Functions: {
      toggle_reaction: {
        Args: { p_message_id: string; p_reaction_code: string };
        Returns: { action: 'added' | 'removed' | 'noop'; reaction_id: string }[];
      };
    };
  };
}

// src/types/index.ts
export type UUID = string;
export type IsoDateString = string;

export interface Profile {
  id: UUID;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  statusMessage: string;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface Channel {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  topic: string;
  isArchived: boolean;
  createdBy: UUID | null;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface ReplySnapshot {
  id: UUID;
  content: string;
  authorUsername: string;
  authorDisplayName: string;
}

export interface ReactionAggregated {
  code: string;
  count: number;
  hasReacted: boolean;
  userIds: UUID[];
}

export interface Message {
  id: UUID;
  clientNonce: string;
  channelId: UUID;
  userId: UUID;
  content: string;
  replyToId: UUID | null;
  replySnapshot: ReplySnapshot | null;
  isEdited: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
  author: Profile;
  reactions: ReactionAggregated[];
  syncStatus?: 'pending' | 'synced' | 'failed';
}

export interface PresencePayload {
  userId: UUID;
  displayName: string;
  avatarUrl: string | null;
  status: 'online' | 'idle' | 'offline';
  onlineAt: string;
}

export interface TypingBroadcastPayload {
  userId: UUID;
  displayName: string;
  isTyping: boolean;
}
```

---

## 2. Infrastructure & Client Modules

### 2.1 Dependencies Pinning
- `@supabase/supabase-js`: `^2.49.1`
- `vue`: `^3.5.13`
- `vue-router`: `^4.5.0`
- `pinia`: `^2.3.0`
- `@vueuse/core`: `^12.5.0`

### 2.2 Supabase Client Singleton (`src/lib/supabaseClient.ts`)

```typescript
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 20,
    },
  },
});
```

### 2.3 Safe UUID Generator (`src/utils/crypto.ts`)

```typescript
export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
```

---

## 3. Composables & State Architecture

### 3.1 `useAuth.ts`
All profile mutations must invoke `updateProfile`. Direct mutation of `profile.value` will fail at compile/runtime due to `readonly()`.

```typescript
import { ref, computed, readonly } from 'vue';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import type { Profile } from '../types';

const currentUser = ref<User | null>(null);
const currentSession = ref<Session | null>(null);
const currentProfile = ref<Profile | null>(null);
const isLoading = ref<boolean>(true);
const authError = ref<string | null>(null);

export function useAuth() {
  const isAuthenticated = computed(() => !!currentUser.value && !!currentProfile.value);

  async function fetchProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    // Self-healing recovery: auto-provisions missing profile row to eliminate redirect loop
    if (!data && currentUser.value) {
      const meta = currentUser.value.user_metadata ?? {};
      const fallbackUsername = meta.username || `user_${userId.slice(0, 8)}`;
      const fallbackDisplayName = meta.display_name || fallbackUsername;
      const fallbackAvatar = meta.avatar_url || null;

      const { data: created, error: insertError } = await supabase
        .from('profiles')
        .upsert({
          id: userId,
          username: fallbackUsername,
          display_name: fallbackDisplayName,
          avatar_url: fallbackAvatar,
        })
        .select('*')
        .single();

      if (!insertError && created) {
        return {
          id: created.id,
          username: created.username,
          displayName: created.display_name,
          avatarUrl: created.avatar_url,
          statusMessage: created.status_message,
          createdAt: created.created_at,
          updatedAt: created.updated_at,
        };
      }
    }

    if (error || !data) {
      authError.value = error ? error.message : 'Profile not found';
      return null;
    }

    return {
      id: data.id,
      username: data.username,
      displayName: data.display_name,
      avatarUrl: data.avatar_url,
      statusMessage: data.status_message,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }

  async function updateProfile(updates: Partial<Pick<Profile, 'displayName' | 'statusMessage' | 'avatarUrl'>>): Promise<boolean> {
    if (!currentUser.value) return false;
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: updates.displayName,
        status_message: updates.statusMessage,
        avatar_url: updates.avatarUrl,
      })
      .eq('id', currentUser.value.id);

    if (error) {
      authError.value = error.message;
      return false;
    }

    if (currentProfile.value) {
      currentProfile.value = {
        ...currentProfile.value,
        ...updates,
      };
    }
    return true;
  }

  async function initializeAuth(): Promise<void> {
    isLoading.value = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      currentSession.value = session;
      currentUser.value = session?.user ?? null;
      if (session?.user) {
        currentProfile.value = await fetchProfile(session.user.id);
      }
    } finally {
      isLoading.value = false;
    }

    supabase.auth.onAuthStateChange(async (_event, session) => {
      currentSession.value = session;
      currentUser.value = session?.user ?? null;
      if (session?.user) {
        currentProfile.value = await fetchProfile(session.user.id);
      } else {
        currentProfile.value = null;
      }
      isLoading.value = false;
    });
  }

  return {
    user: readonly(currentUser),
    profile: readonly(currentProfile),
    session: readonly(currentSession),
    isLoading: readonly(isLoading),
    error: readonly(authError),
    isAuthenticated,
    initializeAuth,
    updateProfile,
  };
}
```

### 3.2 `useChatMessages.ts`
Includes `client_nonce` matching for message deduplication, denormalized `reply_snapshot` processing, and dual `messages`/`reactions` Postgres realtime subscriptions.

```typescript
import { ref, computed } from 'vue';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { generateUUID } from '../utils/crypto';
import type { Message, ReactionAggregated, ReplySnapshot, UUID, Profile } from '../types';

export function useChatMessages(channelId: () => UUID) {
  const messages = ref<Message[]>([]);
  const isLoadingHistory = ref<boolean>(false);
  const hasMoreHistory = ref<boolean>(true);
  const activeSubscription = ref<RealtimeChannel | null>(null);
  const PAGE_LIMIT = 50;

  function aggregateReactions(raw: Array<{ reaction_code: string; user_id: string }>, currentUserId: string): ReactionAggregated[] {
    const map = new Map<string, { count: number; userIds: string[]; hasReacted: boolean }>();
    for (const r of raw) {
      const group = map.get(r.reaction_code) ?? { count: 0, userIds: [], hasReacted: false };
      group.count += 1;
      group.userIds.push(r.user_id);
      if (r.user_id === currentUserId) group.hasReacted = true;
      map.set(r.reaction_code, group);
    }
    return Array.from(map.entries()).map(([code, data]) => ({
      code,
      count: data.count,
      hasReacted: data.hasReacted,
      userIds: data.userIds,
    }));
  }

  async function fetchMessages(currentUserId: string, beforeTimestamp?: string): Promise<void> {
    if (isLoadingHistory.value) return;
    isLoadingHistory.value = true;

    try {
      let query = supabase
        .from('messages')
        .select(`
          id,
          client_nonce,
          channel_id,
          user_id,
          content,
          reply_to_id,
          reply_snapshot,
          is_edited,
          created_at,
          updated_at,
          author:profiles(id, username, display_name, avatar_url, status_message, created_at, updated_at),
          reactions(reaction_code, user_id)
        `)
        .eq('channel_id', channelId())
        .order('created_at', { ascending: false })
        .limit(PAGE_LIMIT);

      if (beforeTimestamp) {
        query = query.lt('created_at', beforeTimestamp);
      }

      const { data, error } = await query;
      if (error) throw error;

      if (!data || data.length < PAGE_LIMIT) {
        hasMoreHistory.value = false;
      }

      const parsed: Message[] = (data || []).map((row) => ({
        id: row.id,
        clientNonce: row.client_nonce,
        channelId: row.channel_id,
        userId: row.user_id,
        content: row.content,
        replyToId: row.reply_to_id,
        replySnapshot: (row.reply_snapshot as unknown as ReplySnapshot) || null,
        isEdited: row.is_edited,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        author: {
          id: row.author.id,
          username: row.author.username,
          displayName: row.author.display_name,
          avatarUrl: row.author.avatar_url,
          statusMessage: row.author.status_message,
          createdAt: row.author.created_at,
          updatedAt: row.author.updated_at,
        },
        reactions: aggregateReactions(row.reactions || [], currentUserId),
        syncStatus: 'synced',
      }));

      if (beforeTimestamp) {
        messages.value = [...messages.value, ...parsed];
      } else {
        messages.value = parsed;
      }
    } finally {
      isLoadingHistory.value = false;
    }
  }

  async function sendMessage(
    content: string,
    replyMessage: Message | null,
    currentAuthor: Profile
  ): Promise<void> {
    const nonce = generateUUID();
    const tempId = 'temp-' + nonce;

    const replySnapshot: ReplySnapshot | null = replyMessage ? {
      id: replyMessage.id,
      content: replyMessage.content.slice(0, 150),
      authorUsername: replyMessage.author.username,
      authorDisplayName: replyMessage.author.displayName,
    } : null;

    const optimisticMessage: Message = {
      id: tempId,
      clientNonce: nonce,
      channelId: channelId(),
      userId: currentAuthor.id,
      content,
      replyToId: replyMessage?.id ?? null,
      replySnapshot,
      isEdited: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      author: currentAuthor,
      reactions: [],
      syncStatus: 'pending',
    };

    messages.value = [optimisticMessage, ...messages.value];

    const { data, error } = await supabase
      .from('messages')
      .insert({
        client_nonce: nonce,
        channel_id: channelId(),
        user_id: currentAuthor.id,
        content,
        reply_to_id: replyMessage?.id ?? null,
        reply_snapshot: replySnapshot as any,
      })
      .select('id, created_at, updated_at')
      .single();

    if (error) {
      const idx = messages.value.findIndex(m => m.clientNonce === nonce);
      if (idx !== -1) {
        messages.value[idx].syncStatus = 'failed';
      }
      return;
    }

    const idx = messages.value.findIndex(m => m.clientNonce === nonce);
    if (idx !== -1) {
      messages.value[idx].id = data.id;
      messages.value[idx].createdAt = data.created_at;
      messages.value[idx].updatedAt = data.updated_at;
      messages.value[idx].syncStatus = 'synced';
    }
  }

  function setupRealtimeListeners(currentUserId: string): void {
    teardownRealtime();

    const channel = supabase.channel(`chatroom:${channelId()}`);

    // Messages stream
    channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId()}` },
        async (payload) => {
          const row = payload.new as any;
          const matchIndex = messages.value.findIndex(m => m.clientNonce === row.client_nonce);

          if (matchIndex !== -1) {
            messages.value[matchIndex].id = row.id;
            messages.value[matchIndex].createdAt = row.created_at;
            messages.value[matchIndex].updatedAt = row.updated_at;
            messages.value[matchIndex].syncStatus = 'synced';
            return;
          }

          if (messages.value.some(m => m.id === row.id)) return;

          const { data: authorData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', row.user_id)
            .single();

          const incoming: Message = {
            id: row.id,
            clientNonce: row.client_nonce,
            channelId: row.channel_id,
            userId: row.user_id,
            content: row.content,
            replyToId: row.reply_to_id,
            replySnapshot: row.reply_snapshot,
            isEdited: row.is_edited,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            author: authorData ? {
              id: authorData.id,
              username: authorData.username,
              displayName: authorData.display_name,
              avatarUrl: authorData.avatar_url,
              statusMessage: authorData.status_message,
              createdAt: authorData.created_at,
              updatedAt: authorData.updated_at,
            } : {
              id: row.user_id,
              username: 'user',
              displayName: 'User',
              avatarUrl: null,
              statusMessage: '',
              createdAt: row.created_at,
              updatedAt: row.updated_at,
            },
            reactions: [],
            syncStatus: 'synced',
          };

          messages.value = [incoming, ...messages.value];
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId()}` },
        (payload) => {
          const row = payload.new as any;
          const target = messages.value.find(m => m.id === row.id);
          if (target) {
            target.content = row.content;
            target.isEdited = row.is_edited;
            target.updatedAt = row.updated_at;
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId()}` },
        (payload) => {
          messages.value = messages.value.filter(m => m.id !== payload.old.id);
        }
      );

    // Reactions stream
    channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reactions' },
        (payload) => {
          const row = payload.new as any;
          const target = messages.value.find(m => m.id === row.message_id);
          if (!target) return;

          const group = target.reactions.find(r => r.code === row.reaction_code);
          if (group) {
            if (!group.userIds.includes(row.user_id)) {
              group.userIds.push(row.user_id);
              group.count += 1;
            }
            if (row.user_id === currentUserId) group.hasReacted = true;
          } else {
            target.reactions.push({
              code: row.reaction_code,
              count: 1,
              hasReacted: row.user_id === currentUserId,
              userIds: [row.user_id],
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'reactions' },
        (payload) => {
          const row = payload.old as any;
          for (const msg of messages.value) {
            for (let i = 0; i < msg.reactions.length; i++) {
              const group = msg.reactions[i];
              const userIdx = group.userIds.indexOf(row.user_id);
              if (userIdx !== -1) {
                group.userIds.splice(userIdx, 1);
                group.count -= 1;
                if (row.user_id === currentUserId) group.hasReacted = false;
                if (group.count <= 0) {
                  msg.reactions.splice(i, 1);
                }
                return;
              }
            }
          }
        }
      )
      .subscribe();

    activeSubscription.value = channel;
  }

  function teardownRealtime(): void {
    if (activeSubscription.value) {
      supabase.removeChannel(activeSubscription.value);
      activeSubscription.value = null;
    }
  }

  const chronologicalMessages = computed(() => [...messages.value].reverse());

  return {
    messages: chronologicalMessages,
    rawDescendingMessages: messages,
    isLoadingHistory,
    hasMoreHistory,
    fetchMessages,
    sendMessage,
    setupRealtimeListeners,
    teardownRealtime,
  };
}
```

### 3.3 `useMessageReactions.ts`
Executes atomic PostgreSQL RPC `toggle_reaction` with deterministic handling of `added`, `removed`, and `noop`.

```typescript
import { supabase } from '../lib/supabaseClient';
import type { UUID } from '../types';

export function useMessageReactions() {
  async function toggleReaction(messageId: UUID, reactionCode: string): Promise<'added' | 'removed' | 'noop'> {
    const { data, error } = await supabase.rpc('toggle_reaction', {
      p_message_id: messageId,
      p_reaction_code: reactionCode,
    });

    if (error || !data || data.length === 0) {
      return 'noop';
    }

    return data[0].action;
  }

  return {
    toggleReaction,
  };
}
```

### 3.4 `useResponsiveLayout.ts`
Handles Android/Blink keyboard shifts and iOS Safari visualViewport shifts.

```typescript
import { ref, computed, onMounted, onUnmounted } from 'vue';

export function useResponsiveLayout() {
  const windowWidth = ref<number>(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const viewportHeight = ref<number>(typeof window !== 'undefined' ? window.innerHeight : 800);
  const isChannelsDrawerOpen = ref<boolean>(false);
  const isMembersDrawerOpen = ref<boolean>(false);

  function handleResize(): void {
    windowWidth.value = window.innerWidth;
    if (window.visualViewport) {
      viewportHeight.value = window.visualViewport.height;
    } else {
      viewportHeight.value = window.innerHeight;
    }

    if (windowWidth.value >= 1024) {
      isChannelsDrawerOpen.value = true;
    } else {
      isChannelsDrawerOpen.value = false;
      isMembersDrawerOpen.value = false;
    }
  }

  onMounted(() => {
    window.addEventListener('resize', handleResize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
      window.visualViewport.addEventListener('scroll', handleResize);
    }
    handleResize();
  });

  onUnmounted(() => {
    window.removeEventListener('resize', handleResize);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', handleResize);
      window.visualViewport.removeEventListener('scroll', handleResize);
    }
  });

  const isMobile = computed(() => windowWidth.value < 768);
  const isTablet = computed(() => windowWidth.value >= 768 && windowWidth.value < 1024);
  const isDesktop = computed(() => windowWidth.value >= 1024);

  function toggleChannelsDrawer(): void {
    isChannelsDrawerOpen.value = !isChannelsDrawerOpen.value;
    if (isChannelsDrawerOpen.value && isMobile.value) {
      isMembersDrawerOpen.value = false;
    }
  }

  function toggleMembersDrawer(): void {
    isMembersDrawerOpen.value = !isMembersDrawerOpen.value;
    if (isMembersDrawerOpen.value && isMobile.value) {
      isChannelsDrawerOpen.value = false;
    }
  }

  function closeAllDrawers(): void {
    if (!isDesktop.value) isChannelsDrawerOpen.value = false;
    isMembersDrawerOpen.value = false;
  }

  return {
    windowWidth,
    viewportHeight,
    isMobile,
    isTablet,
    isDesktop,
    isChannelsDrawerOpen,
    isMembersDrawerOpen,
    toggleChannelsDrawer,
    toggleMembersDrawer,
    closeAllDrawers,
  };
}
```

---

## 4. Mobile & Touch Ergonomics

### 4.1 Viewport Configuration (WCAG 1.4.4 Compliant)
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, interactive-widget=resizes-content">
```

### 4.2 Touch Targets & Interaction CSS
- Minimum tap targets: `min-h-[44px]` applied to `ChannelListItem.vue`, `BaseButton.vue`, and `MessageReactionGroup.vue`.
- Native callout suppression on message cards:
```css
.message-bubble {
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  touch-action: manipulation;
}

.message-bubble-content {
  -webkit-touch-callout: default;
  -webkit-user-select: text;
  user-select: text;
}
```

### 4.3 Dangling Reply Rendering Rules
In `MessageItem.vue`:
- If `message.replyToId !== null && message.replySnapshot !== null`: Render preview strip with clickable jump link to parent.
- If `message.replyToId === null && message.replySnapshot !== null`: Render snapshot content with italicized, muted subtext `(original message deleted)` and pointer-events disabled.

---

## 5. 5-Phase Sequential Queue

### Phase 1: Types, Storage/API Client Config, and Database Setup
- [ ] 1.1 Pin `@supabase/supabase-js@^2.49.1` in `package.json`.
- [ ] 1.2 Export complete relational `Database` schema in `src/types/database.ts` and initialize client in `src/lib/supabaseClient.ts`.
- [ ] 1.3 Implement fallback UUID generator in `src/utils/crypto.ts`.
- [ ] 1.4 Execute PostgreSQL migration: profiles, channels, messages (`client_nonce` unique, `prevent_message_mutation` trigger), reactions, RPC `toggle_reaction`, and realtime publications.
- [ ] 1.5 Export domain models (`Profile`, `Channel`, `Message`, `ReplySnapshot`, `ReactionAggregated`) in `src/types/index.ts`.

### Phase 2: Design Foundation & Atomic UI Primitives
- [ ] 2.1 Set up Discord/Slack dark theme CSS variables in `src/assets/styles/theme.css`.
- [ ] 2.2 Create `BaseButton.vue` with 44x44px minimum touch targets.
- [ ] 2.3 Create `BaseInput.vue` and `BaseTextarea.vue` with focus rings and error states.
- [ ] 2.4 Create `BaseAvatar.vue` with monogram fallback and status dot indicators.
- [ ] 2.5 Create `BaseBadge.vue` for unread indicators and counters.
- [ ] 2.6 Create `BaseDialog.vue` with backdrop-tap-to-dismiss and ESC keyboard handler.
- [ ] 2.7 Create `BaseTooltip.vue` with mobile tap-toggle support.

### Phase 3: Compound Molecules & Feature Components
- [ ] 3.1 Create `UserPresenceBadge.vue` for status display.
- [ ] 3.2 Create `ReactionPickerPopover.vue` with 44x44px selection targets.
- [ ] 3.3 Create `MessageReactionGroup.vue` displaying counts and active toggle states.
- [ ] 3.4 Create `MessageActionMenu.vue` (bottom sheet on mobile, hover bar on desktop).
- [ ] 3.5 Create `MessageItem.vue` supporting touch suppression, pending/synced badges, and deleted parent message fallback formatting.
- [ ] 3.6 Create `MessageInputBox.vue` with auto-expanding input, reply preview strip, and Enter-to-send.
- [ ] 3.7 Create `TypingIndicator.vue` tracking active users.
- [ ] 3.8 Create `ChannelListItem.vue` ensuring `min-h-[44px]` touch targets.

### Phase 4: Domain Logic, Reactive State, and Specialized APIs
- [ ] 4.1 Implement `useAuth.ts` with immutable profile accessors, session management, and self-healing profile recovery.
- [ ] 4.2 Implement `useChannels.ts` for channel listing, validation, and creator administration with default seed channels.
- [ ] 4.3 Implement `useChatMessages.ts` with `client_nonce` deduping, idempotent retry handling, and offline multi-language profanity sanitization.
- [ ] 4.4 Implement `useMessageReactions.ts` consuming the atomic `toggle_reaction` RPC.
- [ ] 4.5 Implement `usePresence.ts` managing real-time channel presence.
- [ ] 4.6 Implement `useTypingIndicator.ts` broadcasting typing activity.
- [ ] 4.7 Implement `useResponsiveLayout.ts` coordinating `visualViewport` adjustments and drawer navigation.
- [ ] 4.8 Implement offline multi-language profanity filter in `src/utils/text.ts` and anonymous guest login in `src/views/AuthView.vue`.

### Phase 5: Complete Page/Screen Assembly & Responsive Shell
- [ ] 5.1 Build `ChannelHeader.vue` with truncated channel title and drawer toggle buttons.
- [ ] 5.2 Build `ChannelListSidebar.vue` with channels list, category dividers, and user control panel.
- [ ] 5.3 Build `MemberListDrawer.vue` grouping online and offline users.
- [ ] 5.4 Build `ChatMessageFeed.vue` with automatic stick-to-bottom and reverse-scroll pagination.
- [ ] 5.5 Build `ChannelModalCreate.vue` with slug validation.
- [ ] 5.6 Build `ChatLayout.vue` unifying desktop 3-pane view and mobile slide-out drawers.
- [ ] 5.7 Build `ChannelChatView.vue` binding feed, input, and realtime state.
- [ ] 5.8 Validate 360px-430px viewports, virtual keyboard resizing on iOS/Android, and concurrent reaction toggling.
