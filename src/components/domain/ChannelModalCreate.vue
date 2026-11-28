<script setup lang="ts">
/**
 * ChannelModalCreate — "create channel" dialog.
 *
 * The slug is auto-derived from the name but becomes independent once the
 * user edits it manually. Live client validation (name/slug rules +
 * uniqueness against loaded channels) precedes the server call; server-side
 * errors surface in the dialog with a full error state.
 */
import { computed, ref, watch } from 'vue';
import BaseButton from '../ui/BaseButton.vue';
import BaseDialog from '../ui/BaseDialog.vue';
import BaseInput from '../ui/BaseInput.vue';
import { useChannels, slugifyChannelName, validateChannelName, validateChannelSlug } from '../../composables/useChannels';
import type { Channel } from '../../types';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    /** Currently known channels, used for slug uniqueness pre-check. */
    existingChannels?: Channel[];
  }>(),
  {
    existingChannels: () => [],
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  created: [channel: Channel];
}>();

defineOptions({ name: 'ChannelModalCreate' });

const channelsApi = useChannels();

const name = ref('');
const slug = ref('');
const description = ref('');
const slugTouched = ref(false);
const submitting = ref(false);
const serverError = ref<string | null>(null);

const trimmedName = computed(() => name.value.trim());
const trimmedSlug = computed(() => slug.value.trim());

const nameError = computed(() => {
  if (!trimmedName.value && !submitting.value) return null;
  return validateChannelName(trimmedName.value);
});

const slugError = computed(() => {
  if (!trimmedSlug.value && !submitting.value) return null;
  const ruleError = validateChannelSlug(trimmedSlug.value);
  if (ruleError) return ruleError;
  if (props.existingChannels.some((c) => c.slug === trimmedSlug.value)) {
    return 'A channel with that slug already exists.';
  }
  return null;
});

const formInvalid = computed(
  () => !!nameError.value || !!slugError.value || !trimmedName.value || !trimmedSlug.value,
);

watch(
  () => name.value,
  (value) => {
    if (!slugTouched.value) slug.value = slugifyChannelName(value);
  },
);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      name.value = '';
      slug.value = '';
      description.value = '';
      slugTouched.value = false;
      serverError.value = null;
      submitting.value = false;
    }
  },
);

async function submit(): Promise<void> {
  if (formInvalid.value || submitting.value) return;
  submitting.value = true;
  serverError.value = null;

  const channel = await channelsApi.createChannel({
    name: trimmedName.value,
    slug: trimmedSlug.value,
    description: description.value,
  });

  submitting.value = false;

  if (!channel) {
    serverError.value = channelsApi.error.value ?? 'Could not create the channel.';
    return;
  }

  emit('update:modelValue', false);
  emit('created', channel);
}

function close(): void {
  emit('update:modelValue', false);
}
</script>

<template>
  <BaseDialog
    :model-value="modelValue"
    title="Create a channel"
    description="Channels are public — everyone who can sign in can join the conversation."
    :max-width="'520px'"
    @update:model-value="close"
    @close="close"
  >
    <form id="create-channel-form" class="flex flex-col gap-4" novalidate @submit.prevent="submit">
      <BaseInput
        v-model="name"
        id="channel-name"
        label="Channel name"
        placeholder="e.g. General chat"
        :error="nameError"
        required
        :maxlength="80"
      />

      <BaseInput
        v-model="slug"
        id="channel-slug"
        label="Channel URL"
        hint="Lowercase letters, numbers, and hyphens — used in the channel URL."
        placeholder="general-chat"
        :error="slugError"
        required
        :maxlength="80"
      />

      <BaseInput
        v-model="description"
        id="channel-description"
        label="Description (optional)"
        placeholder="What is this channel about?"
        :maxlength="200"
      />

      <p
        v-if="serverError"
        class="rounded-chat-md border border-chat-danger/40 bg-chat-danger/10 px-3 py-2 text-xs text-chat-danger-text"
        role="alert"
      >
        {{ serverError }}
      </p>
    </form>

    <template #footer>
      <BaseButton variant="tertiary" :disabled="submitting" @click="close">
        Cancel
      </BaseButton>
      <BaseButton
        type="submit"
        form="create-channel-form"
        :loading="submitting"
        :disabled="formInvalid"
        @click="submit"
      >
        Create channel
      </BaseButton>
    </template>
  </BaseDialog>
</template>