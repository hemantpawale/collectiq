import { expect, test } from '@playwright/test';

test('portfolio: create portfolio handles NBFC Excel columns cleanly without date false-positives', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill('superadmin@demo.com');
  await page.getByLabel('Password').fill('Demo@12345');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByRole('heading', { name: /collections command center/i })).toBeVisible();

  // Go to Create Portfolio
  await page.goto('/portfolio-settings/create');
  await expect(page.getByRole('heading', { name: /create portfolio/i })).toBeVisible();

  const pfName = `E2E-Portfolio-${Date.now()}`;
  await page.getByPlaceholder(/icici auto loan/i).fill(pfName);
  await page.getByRole('button', { name: /next: upload accounts/i }).click();

  // Upload realistic NBFC CSV matching augallocationtc headers (Dealer Code, Emi Amount, Other Charges Due)
  const csvContent = [
    'LOAN NUMBER,BRANCH NAME,CUSTOMER NAME,Mobile Number,DPD,Dealer Code,Other Charges Due,Emi Amount,POS',
    'P22PPDD53008841,MADHUBANI BH,Rampyare Yadav,9876543210,8,60054609,450,4200,48000',
    'PU07PCD56401354,BHAGALPUR,Deepak Mandal,9876543211,9,652179,0,5100,52000',
  ].join('\n');

  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: 'aug-test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvContent, 'utf8'),
  });

  await expect(page.getByText(/2 rows ready/i)).toBeVisible();
  await page.getByRole('button', { name: /next: map columns/i }).click();

  // Verify semantic auto-detection did NOT map Dealer Code -> due_date or Emi Amount -> email
  await expect(page.getByLabel('account_no *')).toHaveValue('LOAN NUMBER');
  await expect(page.getByLabel('customer_name *')).toHaveValue('CUSTOMER NAME');
  await expect(page.getByLabel('mobile *')).toHaveValue('Mobile Number');
  await expect(page.getByLabel('due_date (optional)')).toHaveValue('');
  await expect(page.getByLabel('email')).toHaveValue('');

  await page.getByRole('button', { name: /next: validate rows/i }).click();
  await expect(page.getByText(/valid rows:\s*2/i)).toBeVisible();
  await expect(page.getByText(/errors:\s*0/i)).toBeVisible();

  await page.getByRole('button', { name: /next: confirm/i }).click();
  await page.getByRole('button', { name: /confirm & import/i }).click();

  await expect(page.getByText(new RegExp(`Portfolio Ready: ${pfName}`, 'i'))).toBeVisible();
  await page.getByRole('link', { name: /view portfolio list/i }).click();
  await expect(page.getByText(pfName)).toBeVisible();
});
