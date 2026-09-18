<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { supabase } from '../lib/supabaseClient';
import BaseButton from '../components/ui/BaseButton.vue';
import BaseInput from '../components/ui/BaseInput.vue';

defineOptions({ name: 'AuthView' });

type Mode = 'signin' | 'signup' | 'forgot' | 'reset';

const route = useRoute();
const router = useRouter();

const mode = ref<Mode>('signin');
const email = ref('');
const password = ref('');
const newPassword = ref('');
const username = ref('');
const displayName = ref('');
const guestNickname = ref('');

const submitting = ref(false);
const showErrors = ref(false);
const guestSubmitting = ref(false);
const guestShowErrors = ref(false);
const authError = ref<string | null>(null);
const infoMessage = ref<string | null>(null);

const EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,30}$/;
const GUEST_NICKNAME_PATTERN = /^[a-zA-Z0-9]{2,15}$/;

const alertRef = ref<HTMLElement | null>(null);

watch(authError, (val) => {
  if (val) {
    void nextTick(() => {
      alertRef.value?.focus();
    });
  }
});

onMounted(async () => {
  const hasRecoveryHash = window.location.hash.includes('type=recovery');
  const isResetQuery = route.query.mode === 'reset';

  if (hasRecoveryHash || isResetQuery) {
    const { data } = await supabase.auth.getSession();
    if (hasRecoveryHash || data.session) {
      mode.value = 'reset';
    } else {
      mode.value = 'signin';
      authError.value = 'Password reset session is missing or expired. Please request a new link.';
    }
  }
});

const isSignUp = computed(() => mode.value === 'signup');
const isForgot = computed(() => mode.value === 'forgot');
const isReset = computed(() => mode.value === 'reset');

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

const newPasswordError = computed(() => {
  if (!newPassword.value) return 'New password is required.';
  if (newPassword.value.length < 6) return 'Password must be at least 6 characters.';
  return null;
});

const usernameError = computed(() => {
  if (!isSignUp.value) return null;
  const value = username.value.trim();
  if (!value) return 'Username is required.';
  if (!USERNAME_PATTERN.test(value)) {
    return '3-30 characters: letters, numbers, and underscores only.';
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
    return '2-15 characters: letters and numbers only.';
  }
  return null;
});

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

  if (isReset.value) {
    if (newPasswordError.value) {
      authError.value = newPasswordError.value;
      return;
    }
    submitting.value = true;
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword.value,
      });
      if (error) {
        authError.value = error.message;
        return;
      }
      infoMessage.value = 'Password updated successfully. You can now sign in.';
      mode.value = 'signin';
      password.value = '';
    } finally {
      submitting.value = false;
    }
    return;
  }

  if (isForgot.value) {
    if (emailError.value) {
      authError.value = emailError.value;
      return;
    }
    submitting.value = true;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.value.trim(), {
        redirectTo: `${window.location.origin}/auth?mode=reset`,
      });
      if (error) {
        authError.value = error.message;
        return;
      }
      infoMessage.value = 'Password reset instructions have been sent to your email.';
    } finally {
      submitting.value = false;
    }
    return;
  }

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
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          authError.value = 'Invalid email or password. If you have not created an account yet, click Sign Up above.';
        } else {
          authError.value = error.message;
        }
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

    infoMessage.value = 'Account created. Check your inbox to confirm your email, or sign in if confirmation is disabled.';
    mode.value = 'signin';
    showErrors.value = false;
  } finally {
    submitting.value = false;
  }
}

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

    // Attempt 1: Native Supabase Anonymous Sign-In
    const { data, error } = await supabase.auth.signInAnonymously({
      options: {
        data: {
          username: guestUsername,
          display_name: nickname,
          is_guest: true,
        },
      },
    });

    if (!error && data.session) {
      redirectAfterAuth();
      return;
    }

    // Attempt 2: Automated fallback if Anonymous auth is disabled in dashboard
    const cleanNick = nickname.toLowerCase().replace(/[^a-z0-9]/g, '');
    const fallbackEmail = `guest_${cleanNick}_${Date.now()}_${rand4}@channelcast.io`;
    const fallbackPassword = `Guest_${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}!A1`;

    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email: fallbackEmail,
      password: fallbackPassword,
      options: {
        data: {
          username: guestUsername,
          display_name: nickname,
          is_guest: true,
        },
      },
    });

    if (signUpError) {
      authError.value = signUpError.message;
      return;
    }

    if (signUpData.session) {
      redirectAfterAuth();
      return;
    }

    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email: fallbackEmail,
      password: fallbackPassword,
    });

    if (signInError) {
      authError.value = signInError.message;
      return;
    }

    if (signInData.session) {
      redirectAfterAuth();
    }
  } finally {
    guestSubmitting.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-chat-rail p-4">
    <div class="w-full max-w-md rounded-chat-xl border border-chat-border bg-chat-elevated p-8 shadow-chat-lg">
      <div class="text-center">
        <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-chat-xl bg-chat-brand shadow-chat-lg" aria-hidden="true">
          <svg viewBox="0 0 24 24" class="h-7 w-7 text-white" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </div>
        <h1 class="mt-4 text-2xl font-bold text-chat-primary select-none">
          <template v-if="isReset">Reset your password</template>
          <template v-else-if="isForgot">Recover account</template>
          <template v-else-if="isSignUp">Create your account</template>
          <template v-else>Welcome back</template>
        </h1>
        <p class="mt-1 text-sm text-chat-secondary">
          <template v-if="isReset">Enter your new password below.</template>
          <template v-else-if="isForgot">We will send you a password reset link.</template>
          <template v-else>Real-time public channel chat</template>
        </p>
      </div>

      <!-- Mode toggle (hidden in forgot and reset modes) -->
      <div v-if="!isForgot && !isReset" class="mt-6 grid grid-cols-2 gap-1 rounded-chat-md bg-chat-input p-1" role="group" aria-label="Authentication mode">
        <button
          type="button"
          class="h-9 rounded-chat-sm text-sm font-medium transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          :class="!isSignUp ? 'bg-chat-active text-chat-primary' : 'text-chat-secondary hover:text-chat-primary'"
          :aria-pressed="!isSignUp ? 'true' : 'false'"
          @click="switchMode('signin')"
        >
          Sign in
        </button>
        <button
          type="button"
          class="h-9 rounded-chat-sm text-sm font-medium transition-colors duration-chat-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chat-border-focus"
          :class="isSignUp ? 'bg-chat-active text-chat-primary' : 'text-chat-secondary hover:text-chat-primary'"
          :aria-pressed="isSignUp ? 'true' : 'false'"
          @click="switchMode('signup')"
        >
          Sign up
        </button>
      </div>

      <form class="mt-6 flex flex-col gap-4" novalidate @submit.prevent="submit">
        <div
          v-if="authError"
          ref="alertRef"
          tabindex="-1"
          role="alert"
          class="rounded-chat-md border border-chat-danger/50 bg-chat-danger/10 px-3 py-2.5 text-sm text-chat-danger focus:outline-none focus:ring-2 focus:ring-chat-danger"
        >
          {{ authError }}
        </div>
        <div v-if="infoMessage" role="status" class="rounded-chat-md border border-chat-info/40 bg-chat-info/10 px-3 py-2.5 text-sm text-chat-info">
          {{ infoMessage }}
        </div>

        <!-- Reset Password Mode -->
        <template v-if="isReset">
          <BaseInput
            v-model="newPassword"
            id="auth-new-password"
            label="New password"
            name="newPassword"
            type="password"
            placeholder="Enter at least 6 characters"
            required
            :error="showErrors ? newPasswordError : null"
            @enter="submit"
          />
          <BaseButton type="submit" variant="primary" size="lg" full-width :loading="submitting">
            Save new password
          </BaseButton>
        </template>

        <!-- Forgot Password Mode -->
        <template v-else-if="isForgot">
          <BaseInput
            v-model="email"
            id="auth-email-forgot"
            label="Email"
            name="email"
            type="email"
            placeholder="you@example.com"
            required
            :error="showErrors ? emailError : null"
            @enter="submit"
          />
          <BaseButton type="submit" variant="primary" size="lg" full-width :loading="submitting">
            Send reset instructions
          </BaseButton>
          <div class="text-center">
            <button
              type="button"
              class="text-xs font-medium text-chat-info hover:underline"
              @click="switchMode('signin')"
            >
              Back to sign in
            </button>
          </div>
        </template>

        <!-- Normal Sign In / Sign Up -->
        <template v-else>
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

          <div>
            <BaseInput
              v-model="password"
              id="auth-password"
              label="Password"
              name="password"
              type="password"
              :autocomplete="isSignUp ? 'new-password' : 'current-password'"
              placeholder="Enter password"
              required
              :error="showErrors ? passwordError : null"
              @enter="submit"
            />
            <div v-if="!isSignUp" class="mt-1 text-right">
              <button
                type="button"
                class="text-xs font-medium text-chat-info hover:underline"
                @click="switchMode('forgot')"
              >
                Forgot password?
              </button>
            </div>
          </div>

          <template v-if="isSignUp">
            <BaseInput
              v-model="username"
              id="auth-username"
              label="Username"
              name="username"
              type="text"
              autocomplete="username"
              :maxlength="30"
              placeholder="cool_wizard"
              required
              hint="3-30 characters; letters, numbers, underscores."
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

          <BaseButton type="submit" variant="primary" size="lg" full-width :loading="submitting">
            {{ isSignUp ? 'Create account' : 'Sign in' }}
          </BaseButton>
        </template>
      </form>

      <!-- Guest access (hidden in reset/forgot) -->
      <div v-if="!isForgot && !isReset" class="mt-6">
        <div class="flex items-center gap-3" role="separator" aria-orientation="horizontal">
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
            hint="2-15 characters; letters and numbers only."
            :error="guestShowErrors ? guestNicknameError : null"
            @enter="submitGuest"
          />
          <BaseButton type="submit" variant="secondary" size="lg" full-width :loading="guestSubmitting">
            Continue as Guest
          </BaseButton>
          <p class="text-xs leading-snug text-chat-secondary">
            No email or password needed. You can join a channel instantly with a temporary guest identity.
          </p>
        </form>
      </div>

      <p v-if="!isForgot && !isReset" class="mt-5 text-center text-sm text-chat-secondary">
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