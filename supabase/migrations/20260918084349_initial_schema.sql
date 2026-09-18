-- ============================================================================
-- Initial schema: Real-time Chatroom (Public Channels)
-- Phase 1.4 — PostgreSQL migration
--
-- Tables: profiles, channels, messages, reactions
-- Triggers: auto updated_at, profile auto-provisioning, immutable messages
-- RPC: toggle_reaction (atomic, TOCTOU-free, missing-parent safe)
-- Row Level Security: enabled with authenticated-user policies
-- Realtime: messages + reactions in supabase_realtime with REPLICA IDENTITY FULL
-- Constraints: reply_snapshot schema/size guard on messages
-- ============================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- Function: automatic updated_at timestamp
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
  -- Guest usernames ("guest_<nick>#<rand>") are generated client-side for
  -- anonymous sign-ins, so the length bound must tolerate up to 30 chars.
  constraint username_len check (char_length(username) between 1 and 30),
  constraint display_name_len check (char_length(display_name) >= 1 and char_length(display_name) <= 50)
);

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Automatic profile creation on auth.users signup (search_path pinned)
create or replace function public.handle_new_user()
returns trigger as $$
declare
  raw_username text;
  raw_display_name text;
begin
  -- Anonymous sign-ins may omit username metadata; fall back to a
  -- distinctive guest handle that satisfies username_len.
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

-- Trigger: enforce immutable message columns on update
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

-- Guard: reply_snapshot must be a small, well-formed reply preview object
-- (reject arbitrary JSON injection and oversized payloads).
alter table public.messages add constraint check_reply_snapshot_schema
  check (
    reply_snapshot is null or (
      jsonb_typeof(reply_snapshot) = 'object'
      and pg_column_size(reply_snapshot) <= 2048
      and reply_snapshot ? 'id'
      and reply_snapshot ? 'content'
      and reply_snapshot ? 'authorUsername'
      and reply_snapshot ? 'authorDisplayName'
    )
  );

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

-- Atomic Reaction Toggle RPC (eliminates TOCTOU race condition)
create or replace function public.toggle_reaction(
  p_message_id uuid,
  p_reaction_code text
)
returns table(action text, reaction_id uuid) as $$
declare
  v_deleted_id uuid;
  v_inserted_id uuid;
begin
  -- Guard: the parent message may have been deleted concurrently between the
  -- client's read and this RPC call; without this check the insert below
  -- would raise foreign_key_violation (23503).
  if not exists (select 1 from public.messages where id = p_message_id) then
    return query select 'noop'::text, null::uuid;
    return;
  end if;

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

-- Row Level Security activation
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
drop policy if exists "Authenticated users can create channels" on public.channels;
create policy "Authenticated users can create channels"
  on public.channels for insert to authenticated
  with check (
    auth.uid() = created_by
    and coalesce((auth.jwt()->'user_metadata'->>'is_guest')::boolean, false) = false
  );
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
-- REPLICA IDENTITY FULL: logical replication must publish the full old row on
-- DELETE so Supabase Realtime can evaluate publication filters
-- (e.g. channel_id=eq...) and deliver payload.old values to clients.
alter table public.messages replica identity full;
alter table public.reactions replica identity full;

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.reactions;

-- Seed default public channels (idempotent: skip rows whose slug exists)
insert into public.channels (slug, name, description, topic)
values
  ('general', 'general', 'General community conversation', 'Welcome to Channelcast!'),
  ('technology', 'technology', 'Engineering, code, and architecture discussion', 'Tech and programming chat'),
  ('random', 'random', 'Casual discussions and off-topic topics', 'Non-work and miscellaneous conversation')
on conflict (slug) do nothing;

-- Explicit Table Grants for PostgREST Data API
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant select on table public.channels to anon;
grant select on table public.profiles to anon;

-- Force PostgREST schema cache refresh
notify pgrst, 'reload schema';