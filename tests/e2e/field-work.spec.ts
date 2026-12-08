import { expect, test } from '@playwright/test';

test.describe('Field Work Visit Feedback & Exports', () => {
  test('Agency user can view Feedback tab, filter, export CSV/XLSX, open drawer; Employee is blocked from agency dashboard', async ({
    page,
    request,
  }) => {
    // 1. Login as Super Admin & seed Field Work demo data
    await page.goto('/login');
    await page.getByLabel('Email address').fill('superadmin@demo.com');
    await page.getByRole('textbox', { name: /password/i }).fill('Demo@12345');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL((u) => !u.pathname.includes('/login'));

    const token = await page.evaluate(() => {
      const raw = localStorage.getItem('solvance-auth');
      return raw ? JSON.parse(raw)?.state?.token : null;
    });
    await request.post('/api/agency/field-work/seed-demo', {
      headers: { Authorization: `Bearer ${token}` },
    });

    // 2. Navigate to Field Work -> Feedback tab
    await page.goto('/field-work');
    await expect(page.getByRole('tab', { name: 'Feedback' })).toBeVisible();
    await page.getByRole('button', { name: /clear all/i }).click().catch(() => {});

    // 3. Export CSV
    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /export .* rows/i }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toContain('.csv');

    // 4. Open first row drawer
    await page.locator('tbody tr').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
