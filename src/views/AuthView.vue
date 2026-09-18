<script setup lang="ts">
/**
 * AuthView — sign in / sign up.
 *
 * Fully functional authentication shell: mode toggle, reactive fields with
 * per-field validation, Supabase password auth, accessible error rendering
 * (role="alert"), and auto-redirect that honors the `?redirect=` parameter
 * preserved by the router guard. Signup meta ships `username`/`display_name`
 * so the `handle_new_user()` trigger can provision the profile row.
 */
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { supabase } from '../lib/supabaseClient';
import BaseButton from '../components/ui/BaseButton.vue';
import BaseInput from '../components/ui/BaseInput.vue';

defineOptions({ name: 'AuthView' });

type Mode = 'signin' | 'signup';

const route = useRoute();
const router = useRouter();

const mode = ref<Mode>('signin');
const email = ref('');
const password = ref('');
const username = ref('');
const displayName = ref('');
const guestNickname = ref('');

const submitting = ref(false);
const showErrors = ref(false);
const guestSubmitting = ref(false);
const guestShowErrors = ref(false);
const authError = ref<string | null>(null);
const infoMessage = ref<string | null>(null);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,30}$/;
/** Guest nicknames are strictly alphanumeric, 2–15 characters. */
const GUEST_NICKNAME_PATTERN = /^[a-zA-Z0-9]{2,15}$/;

const isSignUp = computed(() => mode.value === 'signup');

const emailError = computed(() => {
  const value = email.value.trim();
  if (!value) return 'Email is required.';
  if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email address.';
  return null;
});

const passwordError = computed(() => {
  if (!password.value) return 'Password is required.';
  if (password.value.length < 6) return 'Password must be at least 6 characters.';
  return null;
});

const usernameError = computed(() => {
  if (!isSignUp.value) return null;
  const value = username.value.trim();
  if (!value) return 'Username is required.';
  if (!USERNAME_PATTERN.test(value)) {
    return '3–30 characters: letters, numbers, and underscores only.';
  }
  return null;
});

const displayNameError = computed(() => {
  if (!isSignUp.value) return null;
  const value = displayName.value.trim();
  if (!value) return 'Display name is required.';
  if (value.length > 50) return 'Display name must be 50 characters or fewer.';
  return null;
});

const guestNicknameError = computed(() => {
  const value = guestNickname.value.trim();
  if (!value) return 'Guest nickname is required.';
  if (!GUEST_NICKNAME_PATTERN.test(value)) {
    return '2–15 characters: letters and numbers only.';
  }
  return null;
});

/** Same-origin relative paths only — mirrors the router's guard. */
function resolveRedirect(): string {
  const raw = route.query.redirect;
  if (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/';
}

function switchMode(next: Mode): void {
  mode.value = next;
  authError.value = null;
  infoMessage.value = null;
  showErrors.value = false;
  guestShowErrors.value = false;
}

function redirectAfterAuth(): void {
  void router.replace(resolveRedirect());
}

async function submit(): Promise<void> {
  authError.value = null;
  infoMessage.value = null;
  showErrors.value = true;

  const firstError = [
    emailError.value,
    passwordError.value,
    usernameError.value,
    displayNameError.value,
  ].find((message) => message !== null);
  if (firstError) {
    authError.value = firstError;
    return;
  }

  submitting.value = true;
  try {
    if (mode.value === 'signin') {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.value.trim(),
        password: password.value,
      });
      if (error) {
        authError.value = error.message;
        return;
      }
      if (data.session) {
        redirectAfterAuth();
      }
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: email.value.trim(),
      password: password.value,
      options: {
        // Read by handle_new_user() in the initial_schema migration to
        // provision public.profiles on auth.users insert.
        data: {
          username: username.value.trim(),
          display_name: displayName.value.trim(),
        },
      },
    });
    if (error) {
      authError.value = error.message;
      return;
    }
    if (data.session) {
      redirectAfterAuth();
      return;
    }
    // No session ⇒ email confirmation is enabled; the profile trigger fires
    // on confirmation, after which the user signs in normally.
    infoMessage.value =
      'Check your inbox to confirm your email address, then sign in.';
    mode.value = 'signin';
    showErrors.value = false;
  } finally {
    submitting.value = false;
  }
}

/**
 * Anonymous sign-in: creates a session with a formatted guest identity via
 * supabase.auth.signInAnonymously. The profiles row is provisioned by the
 * handle_new_user() trigger from the username/display_name metadata (and
 * self-healed client-side by useAuth.fetchProfile if that ever races or
 * fails). Redirects through resolveRedirect() on session creation.
 */
async function submitGuest(): Promise<void> {
  authError.value = null;
  infoMessage.value = null;
  guestShowErrors.value = true;

  const nickname = guestNickname.value.trim();
  if (!GUEST_NICKNAME_PATTERN.test(nickname)) {
    authError.value = guestNicknameError.value ?? 'Invalid guest nickname.';
    return;
  }

  guestSubmitting.value = true;
  try {
    const rand4 = Math.floor(1000 + Math.random() * 9000);
    const guestUsername = `guest_${nickname}#${rand4}`;

    const { data, error } = await supabase.auth.signInAnonymously({
      options: {
        data: {
          username: guestUsername,
          display_name: nickname,
          is_guest: true,
        },
      },
    });
    if (error) {
      authError.value = error.message;
      return;
    }
    if (data.session) {
      redirectAfterAuth();
    }
  } finally {
    guestSubmitting.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-chat-rail p-4">
    <div
      class="w-full max-w-md rounded-chat-xl border border-chat-border bg-chat-elevated p-8 shadow-chat-lg"
    >
      <div class="text-center">
        <div
          class="mx-auto flex h-14 w-14 items-center justify-center rounded-chat-xl bg-chat-brand shadow-chat-lg"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-7 w-7 text-white"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </div>
        <h1 class="mt-4 text-2xl font-bold text-chat-primary select-none">
          {{ isSignUp ? 'Create your account' : 'Welcome back' }}
        </h1>
        <p class="mt-1 text-sm text-chat-secondary">
          Real-time public channel chat
        </p>
      </div>

      <!-- Mode toggle -->
      <div
        class="mt-6 grid grid-cols-2 gap-1 rounded-chat-md bg-chat-input p-1"
        role="group"
        aria-label="Authentication mode"
      >
        <button
          type="button"
          class="h-9 rounded-chat-sm text-sm font-medium transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          :class="
            !isSignUp
              ? 'bg-chat-active text-chat-primary'
              : 'text-chat-secondary hover:text-chat-primary'
          "
          :aria-pressed="!isSignUp ? 'true' : 'false'"
          @click="switchMode('signin')"
        >
          Sign in
        </button>
        <button
          type="button"
          class="h-9 rounded-chat-sm text-sm font-medium transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          :class="
            isSignUp
              ? 'bg-chat-active text-chat-primary'
              : 'text-chat-secondary hover:text-chat-primary'
          "
          :aria-pressed="isSignUp ? 'true' : 'false'"
          @click="switchMode('signup')"
        >
          Sign up
        </button>
      </div>

      <form class="mt-6 flex flex-col gap-4" novalidate @submit.prevent="submit">
        <!-- Error / status surfaces -->
        <div
          v-if="authError"
          role="alert"
          class="rounded-chat-md border border-chat-danger/50 bg-chat-danger/10 px-3 py-2.5 text-sm text-chat-danger"
        >
          {{ authError }}
        </div>
        <div
          v-if="infoMessage"
          role="status"
          class="rounded-chat-md border border-chat-info/40 bg-chat-info/10 px-3 py-2.5 text-sm text-chat-info"
        >
          {{ infoMessage }}
        </div>

        <BaseInput
          v-model="email"
          id="auth-email"
          label="Email"
          name="email"
          type="email"
          autocomplete="email"
          inputmode="email"
          placeholder="you@example.com"
          required
          :error="showErrors ? emailError : null"
          @enter="submit"
        />

        <BaseInput
          v-model="password"
          id="auth-password"
          label="Password"
          name="password"
          type="password"
          :autocomplete="isSignUp ? 'new-password' : 'current-password'"
          placeholder="••••••••"
          required
          :error="showErrors ? passwordError : null"
          @enter="submit"
        />

        <template v-if="isSignUp">
          <BaseInput
            v-model="username"
            id="auth-username"
            label="Username"
            name="username"
            type="text"
            autocomplete="username"
            :maxlength="30"
            placeholder="e.g. cool_wizard"
            required
            hint="3–30 characters; letters, numbers, underscores."
            :error="showErrors ? usernameError : null"
          />
          <BaseInput
            v-model="displayName"
            id="auth-display-name"
            label="Display name"
            name="displayName"
            type="text"
            autocomplete="name"
            :maxlength="50"
            placeholder="How others see you"
            required
            :error="showErrors ? displayNameError : null"
          />
        </template>

        <BaseButton
          type="submit"
          variant="primary"
          size="lg"
          full-width
          :loading="submitting"
        >
          {{ isSignUp ? 'Create account' : 'Sign in' }}
        </BaseButton>
      </form>

      <!-- Guest access -->
      <div class="mt-6">
        <div
          class="flex items-center gap-3"
          role="separator"
          aria-orientation="horizontal"
        >
          <span class="h-px flex-1 bg-chat-border" aria-hidden="true"></span>
          <span class="select-none text-xs uppercase tracking-wide text-chat-muted">or</span>
          <span class="h-px flex-1 bg-chat-border" aria-hidden="true"></span>
        </div>

        <form class="mt-6 flex flex-col gap-4" novalidate @submit.prevent="submitGuest">
          <BaseInput
            v-model="guestNickname"
            id="auth-guest-nickname"
            label="Guest nickname"
            name="guestNickname"
            type="text"
            :maxlength="15"
            placeholder="e.g. Nova"
            autocomplete="nickname"
            required
            hint="2–15 characters; letters and numbers only."
            :error="guestShowErrors ? guestNicknameError : null"
            @enter="submitGuest"
          />
          <BaseButton
            type="submit"
            variant="secondary"
            size="lg"
            full-width
            :loading="guestSubmitting"
          >
            Continue as Guest
          </BaseButton>
          <p class="text-xs leading-snug text-chat-secondary">
            No email or password needed. You can join a channel instantly with
            a temporary guest identity.
          </p>
        </form>
      </div>

      <p class="mt-5 text-center text-sm text-chat-secondary">
        {{ isSignUp ? 'Already have an account?' : 'New to Channelcast?' }}
        <button
          type="button"
          class="font-medium text-chat-info underline underline-offset-2 transition-colors duration-chat-fast hover:text-chat-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          @click="switchMode(isSignUp ? 'signin' : 'signup')"
        >
          {{ isSignUp ? 'Sign in' : 'Create an account' }}
        </button>
      </p>
    </div>
  </div>
</template>