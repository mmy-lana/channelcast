import { ref } from 'vue';
import { supabase } from '../lib/supabaseClient';
import { maskProfanity } from '../utils/text';
import type { Database } from '../types/database';
import type { Channel } from '../types';

type ChannelRow = Database['public']['Tables']['channels']['Row'];

export const CHANNEL_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const channels = ref<Channel[]>([]);
const isLoading = ref<boolean>(false);
const channelsError = ref<string | null>(null);

/**
 * Tears down module-level channel state (STATE-01). Called on sign-out so
 * account A's channels never leak into account B's session; keeps the
 * singleton consistent without requiring a page reload.
 */
export function resetChannelsState(): void {
  channels.value = [];
  channelsError.value = null;
}

export function slugifyChannelName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateChannelName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 2) return 'Name must be at least 2 characters.';
  if (trimmed.length > 80) return 'Name must be 80 characters or fewer.';
  return null;
}

export function validateChannelSlug(slug: string): string | null {
  const trimmed = slug.trim();
  if (trimmed.length < 2) return 'Slug must be at least 2 characters.';
  if (trimmed.length > 80) return 'Slug must be 80 characters or fewer.';
  if (!CHANNEL_SLUG_PATTERN.test(trimmed)) {
    return 'Use lowercase letters, numbers, and single hyphens between words.';
  }
  return null;
}

function mapChannelRow(row: ChannelRow): Channel {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    topic: row.topic,
    isArchived: row.is_archived,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sortByName(list: Channel[]): Channel[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

export function useChannels() {
  async function fetchChannels(): Promise<void> {
    if (isLoading.value) return;
    isLoading.value = true;
    channelsError.value = null;
    try {
      const { data, error } = await supabase
        .from('channels')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      channels.value = (data ?? []).map(mapChannelRow);
    } catch (err) {
      channelsError.value = err instanceof Error ? err.message : 'Failed to load channels.';
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchChannelBySlug(slug: string): Promise<Channel | null> {
    channelsError.value = null;
    const { data, error } = await supabase
      .from('channels')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();
    if (error) {
      channelsError.value = error.message;
      return null;
    }
    if (!data) return null;
    const channel = mapChannelRow(data);
    if (!channels.value.some((c) => c.id === channel.id)) {
      channels.value = sortByName([...channels.value, channel]);
    }
    return channel;
  }

  function findChannelBySlug(slug: string): Channel | undefined {
    return channels.value.find((c) => c.slug === slug);
  }

  async function isSlugAvailable(slug: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('channels')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (error) {
      channelsError.value = error.message;
      return false;
    }
    return data === null;
  }

  async function createChannel(input: {
    name: string;
    slug: string;
    description?: string;
  }): Promise<Channel | null> {
    channelsError.value = null;

    const nameError = validateChannelName(input.name);
    const slugError = validateChannelSlug(input.slug);
    if (nameError || slugError) {
      channelsError.value = nameError ?? slugError;
      return null;
    }

    // SEC-01: mask profanity at the write boundary so the persisted row and
    // any later render always carry the sanitized name/description. The slug
    // is sanitized the same way, then masked asterisks are folded to 'x' so
    // the result still satisfies CHANNEL_SLUG_PATTERN.
    const sanitizedName = maskProfanity(input.name.trim());
    const sanitizedDesc = maskProfanity(input.description?.trim() ?? '');
    const sanitizedSlug = maskProfanity(input.slug.trim()).replace(/\*/g, 'x');

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      channelsError.value = 'You must be signed in to create a channel.';
      return null;
    }

    if (userData.user.user_metadata?.is_guest) {
      channelsError.value = 'Guest accounts cannot create channels. Please create a permanent account.';
      return null;
    }

    const available = await isSlugAvailable(sanitizedSlug);
    if (!available) {
      channelsError.value = 'A channel with that slug already exists.';
      return null;
    }

    const { data, error } = await supabase
      .from('channels')
      .insert({
        name: sanitizedName,
        slug: sanitizedSlug,
        description: sanitizedDesc,
        created_by: userData.user.id,
      })
      .select('*')
      .single();

    if (error || !data) {
      channelsError.value = error ? error.message : 'Failed to create the channel.';
      return null;
    }

    const channel = mapChannelRow(data);
    channels.value = sortByName([...channels.value, channel]);
    return channel;
  }

  async function updateChannel(
    id: string,
    updates: { name?: string; slug?: string; description?: string; topic?: string },
  ): Promise<boolean> {
    channelsError.value = null;

    if (updates.name !== undefined && validateChannelName(updates.name)) {
      channelsError.value = validateChannelName(updates.name);
      return false;
    }
    if (updates.slug !== undefined && validateChannelSlug(updates.slug)) {
      channelsError.value = validateChannelSlug(updates.slug);
      return false;
    }

    const payload: Database['public']['Tables']['channels']['Update'] = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.slug !== undefined) payload.slug = updates.slug.trim();
    if (updates.description !== undefined) payload.description = updates.description.trim();
    if (updates.topic !== undefined) payload.topic = updates.topic.trim();

    const { data, error } = await supabase
      .from('channels')
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !data) {
      channelsError.value = error ? error.message : 'Failed to update the channel.';
      return false;
    }

    const updated = mapChannelRow(data);
    channels.value = sortByName(
      channels.value.map((c) => (c.id === updated.id ? updated : c)),
    );
    return true;
  }

  async function archiveChannel(id: string, archived: boolean): Promise<boolean> {
    channelsError.value = null;
    const { data, error } = await supabase
      .from('channels')
      .update({ is_archived: archived })
      .eq('id', id)
      .select('*')
      .single();

    if (error || !data) {
      channelsError.value = error ? error.message : 'Failed to archive the channel.';
      return false;
    }

    const updated = mapChannelRow(data);
    channels.value = channels.value.map((c) => (c.id === updated.id ? updated : c));
    return true;
  }

  async function deleteChannel(id: string): Promise<boolean> {
    channelsError.value = null;
    const { error } = await supabase.from('channels').delete().eq('id', id);
    if (error) {
      channelsError.value = error.message;
      return false;
    }
    channels.value = channels.value.filter((c) => c.id !== id);
    return true;
  }

  return {
    channels,
    isLoading,
    error: channelsError,
    fetchChannels,
    fetchChannelBySlug,
    findChannelBySlug,
    createChannel,
    updateChannel,
    archiveChannel,
    deleteChannel,
    isSlugAvailable,
  };
}