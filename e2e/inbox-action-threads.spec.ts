import { expect, test } from '@playwright/test';
import { installMockApi } from './support/fixtures';

for (const width of [1440, 390]) test(`live action threads preserve raw mail and update at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 900 });
  await installMockApi(page);
  const source = { id: 'message-a', subject: 'Approve the package name', from: 'arm', mailbox: 'inbox', unread: true, timestamp: '2026-11-12T10:00:00Z' };
  let status = 'open';
  let fail = false;
  const writes: string[] = [];
  page.on('request', request => { if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()) && /\/mail\//.test(request.url())) writes.push(request.url()); });
  await page.route('**/api/workbench/inbox/action-threads', route => {
    if (fail) return route.fulfill({ status: 503, json: { error: 'Provider unavailable' } });
    return route.fulfill({ json: { revision: status, status: 'ready', preparedAt: source.timestamp, checkedAt: source.timestamp,
      detail: 'Prepared', sources: [source], needsReview: [],
      threads: [{ id: 'stable-thread', title: 'Approve the public name', status, review: false, sourceIds: [source.id],
        context: 'The proposed name is waiting for human approval.', action: status === 'open' ? 'Confirm the public name.' : '', updatedAt: source.timestamp }] } });
  });
  await page.route('**/api/workbench/inbox/action-threads/sources/message-a', route => route.fulfill({ json: { source: { ...source, body: 'Original: please approve this name.' } } }));
  await page.goto('/messaging');
  if (width < 640) {
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
  }
  await expect(page.getByRole('heading', { name: 'Approve the public name' })).toBeVisible();
  await page.getByText('Original messages (1)', { exact: true }).click();
  await page.getByText('Approve the package name', { exact: false }).click();
  await expect(page.getByText('Original: please approve this name.', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('action-threads.png') });
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Raw messages', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Raw messages', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Current action threads' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Action threads', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Approve the public name' })).toBeVisible();
  status = 'resolved';
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByText('No open action threads in this snapshot.')).toBeVisible();
  await page.getByLabel('Include thread history').check();
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
  fail = true;
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Showing the last prepared snapshot');
  await expect(page.getByRole('heading', { name: 'Approve the public name' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
