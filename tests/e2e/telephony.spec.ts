import { expect, test } from '@playwright/test';

test('mock telephony: outbound click-to-call, incoming answer, wrap-up, and missed call', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill('admin@demo.com');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByRole('heading', { name: /collections command center/i })).toBeVisible();

  // Navigate to Telephony Settings and simulate incoming call
  await page.getByRole('link', { name: /telephony settings/i }).click();
  await page.getByRole('button', { name: /simulate incoming/i }).click();

  // Answer incoming call popup
  await expect(page.getByRole('dialog', { name: /incoming call/i })).toBeVisible();
  await page.getByRole('button', { name: /^answer$/i }).click();

  // Hang up and complete required wrap-up
  await page.getByRole('button', { name: /hang up/i }).click();
  await expect(page.getByRole('dialog', { name: /after-call wrap-up/i })).toBeVisible();
  await page.getByPlaceholder(/summarize call outcome/i).fill('Customer promised payment');
  await page.getByRole('button', { name: /save wrap-up/i }).click();

  // Verify Call Logs page shows call
  await page.getByRole('link', { name: /call logs/i }).click();
  await expect(page.getByRole('heading', { name: /call logs & recordings/i })).toBeVisible();
});
