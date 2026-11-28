import { expect, test } from '@playwright/test';

// Smoke: the app shell mounts from the production build even with the
// Supabase backend unreachable (INFRA-001's outage is the degraded state the
// shell must survive).
test('app shell renders the landing experience', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.locator('#app')).not.toBeEmpty();
});

test('deep links serve the SPA shell (BUG-001 rewrite)', async ({ page }) => {
  const response = await page.goto('/channels/general');
  expect(response?.status()).toBe(200);
});

// The prototype's Supabase project no longer resolves, so the app boots into
// its local demo backend. That path is deterministic — no network, seeded
// data — which makes the full guest journey testable end to end.
test('a guest can join and post in local demo mode', async ({ page }) => {
  await page.goto('/auth');
  await expect(page.getByText(/Local demo mode/i)).toBeVisible();

  await page.getByLabel('Guest nickname').fill('Rin');
  await page.getByRole('button', { name: 'Continue as Guest' }).click();

  await expect(page).toHaveURL(/\/channels\//);
  await expect(page.getByText(/Selamat datang di Channelcast|lolos kontras/i).first()).toBeVisible();

  const composer = page.getByRole('textbox', { name: /Message #/ }).first();
  await composer.click();
  await composer.fill('Pesan uji e2e');
  await composer.press('Enter');

  // The live region also announces the message, so match the bubble exactly.
  await expect(page.getByText('Pesan uji e2e', { exact: true })).toBeVisible();
});

test('an empty guest nickname is reported once, on the field itself', async ({ page }) => {
  await page.goto('/auth');
  await page.getByRole('button', { name: 'Continue as Guest' }).click();

  await expect(page.getByText('Guest nickname is required.')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Continue as Guest' })).toBeEnabled();
});
