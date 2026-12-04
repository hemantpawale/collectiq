import { expect, test } from '@playwright/test';

test('orange + navy theme: no old blue brand colors and zero console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/login');
  await page.getByLabel('Email address').fill('admin@demo.com');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByRole('heading', { name: /collections command center/i })).toBeVisible();

  // Ensure primary CSS variable is Orange (#C2410C in light, #F97316 in dark), never old #0B5C8E
  const primaryVal = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--primary').trim().toUpperCase(),
  );
  expect(['#C2410C', '#F97316']).toContain(primaryVal);
  expect(primaryVal).not.toBe('#0B5C8E');

  expect(errors).toEqual([]);
});
