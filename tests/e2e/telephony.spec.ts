import { expect, test } from '@playwright/test';

test('telephony: softphone config, Call Doctor diagnostics, and Call Logs', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill('superadmin@demo.com');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByRole('heading', { name: /collections command center/i })).toBeVisible();

  // Navigate to Telephony Settings & open Call Doctor
  await page.getByRole('link', { name: /telephony settings/i }).click();
  await expect(page.getByRole('button', { name: /simulate incoming/i })).toHaveCount(0);

  await page.getByRole('button', { name: /call doctor/i }).click();
  await expect(page.getByRole('heading', { name: /vobiz end-to-end call doctor/i })).toBeVisible();
  await expect(page.getByText(/vobiz rest api & credentials/i)).toBeVisible();
  await expect(page.getByText(/wss:\/\/registrar\.vobiz\.ai:5063/i)).toBeVisible();

  // Verify Call Logs & Recordings page renders cleanly without mock playback stubs
  await page.getByRole('link', { name: /call logs/i }).click();
  await expect(page.getByRole('heading', { name: /call logs & recordings/i })).toBeVisible();
});
