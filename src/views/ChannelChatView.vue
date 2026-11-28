<script setup lang="ts">
/**
 * ChannelChatView — the main chat screen (routes "/" and "/channels/:slug").
 *
 * Composes auth, channels, message history/realtime, reactions, presence,
 * and typing into the four application states: auth splash, sign-in prompt,
 * channel selection/resolution, and the live channel. Channel switching
 * tears down and re-establishes subscriptions; failed sends can be retried;
 * replies/edit/delete/jump-to are wired end to end.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BaseButton from '../components/ui/BaseButton.vue';
import DemoModeNotice from '../components/compound/DemoModeNotice.vue';
import ChatLayout from '../layouts/ChatLayout.vue';
import ChannelHeader from '../components/domain/ChannelHeader.vue';
import ChannelListSidebar from '../components/domain/ChannelListSidebar.vue';
import ChatMessageFeed from '../components/domain/ChatMessageFeed.vue';
import ChannelModalCreate from '../components/domain/ChannelModalCreate.vue';
import MemberListDrawer from '../components/domain/MemberListDrawer.vue';
import MessageInputBox from '../components/compound/MessageInputBox.vue';
import TypingIndicator from '../components/compound/TypingIndicator.vue';
import { useAuth } from '../composables/useAuth';
import { useChannels } from '../composables/useChannels';
import { useChatMessages } from '../composables/useChatMessages';
import { useMessageReactions } from '../composables/useMessageReactions';
import { usePresence } from '../composables/usePresence';
import { useTypingIndicator } from '../composables/useTypingIndicator';
import type { Channel, Message, Profile } from '../types';

defineOptions({ name: 'ChannelChatView' });

const route = useRoute();
const router = useRouter();

const auth = useAuth();
const channelsApi = useChannels();
const chat = useChatMessages(() => currentChannel.value?.id ?? '');
const reactions = useMessageReactions();
const presence = usePresence({
  channelId: () => currentChannel.value?.id ?? '',
  currentUser: () => {
    const profile = auth.profile.value;
    if (!profile) return null;
    return { userId: profile.id, displayName: profile.displayName, avatarUrl: profile.avatarUrl };
  },
});
const typing = useTypingIndicator({
  channelId: () => currentChannel.value?.id ?? '',
  userId: () => auth.profile.value?.id ?? '',
  displayName: () => auth.profile.value?.displayName ?? '',
});

// Top-level bindings so templates auto-unwrap nested refs.
const channelList = channelsApi.channels;
const channelsLoading = channelsApi.isLoading;
const channelsError = channelsApi.error;
const chatMessages = chat.messages;
const hasMoreHistory = chat.hasMoreHistory;
const isLoadingHistory = chat.isLoadingHistory;
const presenceList = presence.presences;
const typingUsers = typing.typingUsers;

const currentSlug = computed(() => {
  const slug = route.params.slug;
  return slug ? String(slug) : null;
});

const currentChannel = computed<Channel | null>(
  () =>
    channelsApi.findChannelBySlug(currentSlug.value ?? '') ??
    currentChannelFallback.value,
);

/** Channel resolved directly from the URL when not in the loaded list yet. */
const currentChannelFallback = ref<Channel | null>(null);
const notFound = ref(false);
const initialMessagesLoading = ref(true);
const chatError = ref<string | null>(null);
const sending = ref(false);

const replyingTo = ref<Message | null>(null);
const editingMessage = ref<Message | null>(null);
const createModalOpen = ref(false);

const feedRef = ref<InstanceType<typeof ChatMessageFeed> | null>(null);
const channelCreator = ref<Profile | null>(null);

// ---------------------------------------------------------------------------
// Channel + session orchestration
// ---------------------------------------------------------------------------

const isRetrying = ref(false);
const retryCooldown = ref(0);
let retryTimer: number | undefined;

async function handleRetryConnection(): Promise<void> {
  if (isRetrying.value || retryCooldown.value > 0) return;
  isRetrying.value = true;
  try {
    await auth.initializeAuth();
  } finally {
    isRetrying.value = false;
    retryCooldown.value = 3;
    if (retryTimer !== undefined) window.clearInterval(retryTimer);
    retryTimer = window.setInterval(() => {
      retryCooldown.value -= 1;
      if (retryCooldown.value <= 0) {
        window.clearInterval(retryTimer);
        retryTimer = undefined;
      }
    }, 1000);
  }
}

onMounted(async () => {
  await auth.initializeAuth();
  if (auth.isAuthenticated.value) {
    void channelsApi.fetchChannels();
  }
});

/** Load the channel list once the session is ready. */
watch(
  () => auth.isAuthenticated.value,
  (authenticated) => {
    if (authenticated) void channelsApi.fetchChannels();
  },
  { immediate: true },
);

/** Resolve the channel for the current route (list lookup, then by-slug fetch). */
watch(
  [() => auth.isAuthenticated.value, () => channelList.value, currentSlug],
  async ([authenticated, , slug]) => {
    if (!authenticated) return;

    if (!slug) {
      if (channelList.value.length > 0) {
        void router.replace({ name: 'channel-chat', params: { slug: channelList.value[0].slug } });
      }
      return;
    }

    notFound.value = false;
    let channel: Channel | null = channelsApi.findChannelBySlug(slug) ?? null;
    if (!channel) {
      channel = await channelsApi.fetchChannelBySlug(slug);
    }
    currentChannelFallback.value = channel;
    notFound.value = !currentChannel.value;
  },
  { immediate: true },
);

/** Attach/detach realtime + history per channel/user. */
watch(
  [() => currentChannel.value?.id, () => auth.profile.value?.id],
  ([channelId, userId]) => {
    chat.teardownRealtime();
    presence.leave();
    typing.teardown();

    if (!channelId || !userId) {
      chat.reset();
      return;
    }

    chat.reset();
    chatError.value = null;
    initialMessagesLoading.value = true;
    void chat
      .fetchMessages(userId)
      .catch((err: unknown) => {
        chatError.value = err instanceof Error ? err.message : 'Failed to load messages.';
      })
      .finally(() => {
        initialMessagesLoading.value = false;
      });
    chat.setupRealtimeListeners(userId);
    presence.join();
    typing.setup();
  },
);

/** Resolve the channel creator for the offline member list. */
watch(
  () => currentChannel.value?.createdBy,
  async (creatorId) => {
    channelCreator.value = null;
    if (!creatorId) return;
    channelCreator.value = await auth.fetchProfile(creatorId);
  },
);

onBeforeUnmount(() => {
  if (retryTimer !== undefined) window.clearInterval(retryTimer);
  chat.teardownRealtime();
  presence.leave();
  typing.teardown();
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const offlineMembers = computed<Profile[]>(() => {
  const members: Profile[] = [];
  if (auth.profile.value) members.push(auth.profile.value);
  if (channelCreator.value) members.push(channelCreator.value);
  return members;
});

function goToChannel(channel: Channel): void {
  void router.push({ name: 'channel-chat', params: { slug: channel.slug } });
}

function onChannelCreated(channel: Channel): void {
  void router.push({ name: 'channel-chat', params: { slug: channel.slug } });
}

async function logout(): Promise<void> {
  typing.teardown();
  presence.leave();
  await auth.signOut();
}

async function onSend(content: string): Promise<void> {
  const profile = auth.profile.value;
  if (!profile) return;
  sending.value = true;
  await chat.sendMessage(content, replyingTo.value, profile);
  sending.value = false;
  replyingTo.value = null;
  editingMessage.value = null;
}

function startReply(message: Message): void {
  editingMessage.value = null;
  replyingTo.value = message;
}

function cancelReply(): void {
  replyingTo.value = null;
}

function startEdit(message: Message): void {
  replyingTo.value = null;
  editingMessage.value = message;
}

function cancelEdit(): void {
  editingMessage.value = null;
}

async function saveEdit(content: string): Promise<void> {
  const message = editingMessage.value;
  if (!message || message.syncStatus) return;
  const ok = await chat.editMessage(message.id, content);
  if (ok) editingMessage.value = null;
}

function deleteMessage(message: Message): void {
  void chat.deleteMessage(message.id);
}

function retrySend(message: Message): void {
  void chat.retryMessage(message);
}

function toggleReactionOn(code: string, message: Message): void {
  void reactions.toggleReaction(message.id, code);
}

function jumpTo(messageId: string): void {
  feedRef.value?.scrollToMessage(messageId);
}

function loadOlder(): void {
  const profile = auth.profile.value;
  const oldest = chat.rawDescendingMessages.value.at(-1);
  if (!profile || !oldest) return;
  void chat.fetchMessages(profile.id, oldest.createdAt);
}

function onTyping(isTyping: boolean): void {
  if (isTyping) typing.startTyping();
  else typing.stopTyping();
}
</script>

<template>
  <div class="h-full w-full overflow-hidden">
    <!-- Auth splash -->
    <div
      v-if="auth.isLoading.value"
      class="flex h-full flex-col items-center justify-center gap-3"
      role="status"
      aria-label="Loading"
    >
      <span class="h-8 w-8 animate-spin rounded-chat-full border-2 border-chat-brand border-t-transparent" />
      <p class="text-sm text-chat-secondary">Loading…</p>
    </div>

    <!-- Backend/Database Error or Degraded Session State -->
    <div
      v-else-if="auth.session.value && !auth.isAuthenticated.value"
      class="flex h-full flex-col items-center justify-center gap-4 bg-chat-canvas px-6 text-center"
      role="alert"
    >
      <div class="flex h-14 w-14 items-center justify-center rounded-chat-xl bg-chat-danger/15 text-chat-danger-text">
        <svg viewBox="0 0 24 24" class="h-7 w-7" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <h1 class="text-xl font-bold text-chat-primary select-none">Database Connection Error</h1>
      <div class="max-w-md space-y-2 text-sm text-chat-secondary">
        <p>{{ auth.error.value || 'Could not load your profile from Supabase.' }}</p>
        <div class="rounded-chat-md border border-chat-border bg-chat-elevated p-3 text-left font-mono text-xs text-chat-muted">
          <p class="font-semibold text-chat-primary font-sans mb-1">Required Resolution:</p>
          <p>1. Open your Supabase Dashboard.</p>
          <p>2. Navigate to SQL Editor.</p>
          <p>3. Run supabase/migrations/20260918084349_initial_schema.sql</p>
        </div>
      </div>
      <div class="flex gap-3 mt-2">
        <BaseButton
          variant="secondary"
          :loading="isRetrying"
          :disabled="retryCooldown > 0"
          @click="handleRetryConnection"
        >
          {{ retryCooldown > 0 ? `Wait (${retryCooldown}s)` : 'Retry Connection' }}
        </BaseButton>
        <BaseButton variant="danger" @click="logout()">
          Sign Out
        </BaseButton>
      </div>
    </div>

    <!-- Signed-out prompt (strictly when no session exists) -->
    <div
      v-else-if="!auth.session.value"
      class="flex h-full flex-col items-center justify-center gap-5 bg-chat-canvas px-6"
    >
      <div
        class="flex h-16 w-16 items-center justify-center rounded-chat-xl bg-chat-brand shadow-chat-lg"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" class="h-8 w-8 text-white" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>
      <div class="text-center">
        <h1 class="text-2xl font-bold text-chat-primary select-none">Channelcast</h1>
        <p class="mt-1 max-w-sm text-sm text-chat-secondary">
          A lightweight real-time chatroom for public channels. Sign in to start chatting.
        </p>
      </div>
      <BaseButton size="lg" @click="router.push('/auth')">
        Sign in
      </BaseButton>
    </div>

    <!-- Channel not found -->
    <div
      v-else-if="notFound && !currentChannel"
      class="flex h-full flex-col items-center justify-center gap-4 px-6 text-center"
    >
      <p class="text-lg font-semibold text-chat-primary select-none">Channel not found</p>
      <p class="max-w-sm text-sm text-chat-secondary">
        This channel doesn't exist or has been archived.
      </p>
      <BaseButton
        v-if="channelList.length > 0"
        variant="secondary"
        @click="goToChannel(channelList[0])"
      >
        Back to {{ channelList[0].name }}
      </BaseButton>
    </div>

    <!-- Main app -->
    <template v-else>
      <ChatLayout>
      <template #channels>
        <ChannelListSidebar
          :channels="channelList"
          :current-user="auth.profile.value"
          :active-slug="currentSlug"
          :is-loading="channelsLoading"
          :error="channelsError"
          @select="goToChannel"
          @create="createModalOpen = true"
          @logout="logout"
          @retry="channelsApi.fetchChannels()"
        />
      </template>

      <template #default>
        <DemoModeNotice />
        <ChannelHeader :channel="currentChannel" />

        <ChatMessageFeed
          v-if="currentChannel"
          ref="feedRef"
          :messages="chatMessages"
          :current-user-id="auth.profile.value?.id ?? ''"
          :has-more="hasMoreHistory"
          :is-loading-older="isLoadingHistory"
          :is-loading-initial="initialMessagesLoading"
          :error="chatError"
          @load-older="loadOlder"
          @jump-to="jumpTo"
          @reply="startReply"
          @edit="startEdit"
          @delete="deleteMessage"
          @retry-send="retrySend"
          @react-toggle="toggleReactionOn"
        />

        <!-- No-channel placeholder -->
        <div
          v-else
          class="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center"
        >
          <p class="text-base font-semibold text-chat-primary select-none">
            {{ channelList.length === 0 ? 'No channels yet' : 'Welcome to Channelcast' }}
          </p>
          <p class="max-w-sm text-sm text-chat-secondary">
            {{
              channelList.length === 0
                ? 'Create the first channel to get the conversation started.'
                : 'Pick a channel from the sidebar to start chatting.'
            }}
          </p>
          <BaseButton
            v-if="channelList.length === 0"
            variant="secondary"
            @click="createModalOpen = true"
          >
            Create channel
          </BaseButton>
        </div>

        <TypingIndicator :typing-users="typingUsers" />

        <MessageInputBox
          v-if="currentChannel"
          :replying-to="replyingTo"
          :editing-message="editingMessage"
          :sending="sending"
          :placeholder="`Message #${currentChannel.name}`"
          @send="onSend"
          @cancel-reply="cancelReply"
          @edit-save="saveEdit"
          @edit-cancel="cancelEdit"
          @typing="onTyping"
        />
      </template>

      <template #members>
        <MemberListDrawer
          :online-users="presenceList"
          :offline-users="offlineMembers"
          :current-user-id="auth.profile.value?.id ?? ''"
        />
      </template>
      </ChatLayout>

      <ChannelModalCreate
        v-model="createModalOpen"
        :existing-channels="channelList"
        @created="onChannelCreated"
      />
    </template>
  </div>
</template>