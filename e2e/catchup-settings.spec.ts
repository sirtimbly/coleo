import { expect, test } from '@playwright/test';
import { installMockApi } from './support/fixtures';

for (const width of [1440, 390]) test(`catch-up limits save and reload at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await installMockApi(page);
  await page.route('**/api/workbench/profiles', route => route.fulfill({ json: { profiles: [] } }));
  let settings = { inputBytes: 100000, batchMessages: 64 };
  let reject = false;
  await page.route('**/api/workbench/inbox/catch-up/settings', route => {
    if (route.request().method() === 'PUT') {
      if (reject) return route.fulfill({ status: 500, json: { error: 'Settings could not be saved' } });
      settings = route.request().postDataJSON();
    }
    return route.fulfill({ json: { settings } });
  });
  await page.goto('/settings');
  const bytes = page.getByLabel('Discovery context budget (UTF-8 bytes)');
  await expect(bytes).toHaveValue('100000');
  await bytes.fill('1000000');
  await page.getByLabel('Maximum message parts per batch').fill('512');
  await page.getByRole('button', { name: 'Save catch-up settings', exact: true }).click();
  await expect(page.getByText('Saved. The next catch-up will use these limits.')).toBeVisible();
  await page.reload();
  await expect(bytes).toHaveValue('1000000');
  await expect(page.getByLabel('Maximum message parts per batch')).toHaveValue('512');
  reject = true;
  await bytes.fill('2000000');
  await page.getByRole('button', { name: 'Save catch-up settings', exact: true }).click();
  await expect(page.getByText('Settings could not be saved', { exact: true })).toBeVisible();
  expect(settings.inputBytes).toBe(1000000);
  await expect(bytes).toHaveValue('2000000');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
