import { expect, test } from '@playwright/test';

test('login -> dashboard -> filter -> export', async ({ page }) => {
  await page.goto('/login');

  await page.getByLabel('Email address').fill('admin@demo.com');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByRole('heading', { name: /collections command center/i })).toBeVisible();

  // Filter by clicking a KPI card
  await page.getByRole('button', { name: /promise to pay/i }).click();
  await expect(page.getByText('KPI: PTP')).toBeVisible();

  // Export Excel from DP Code Summary card
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /export dp code summary – flows to excel/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('.xlsx');
});
