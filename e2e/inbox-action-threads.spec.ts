import { expect, test } from '@playwright/test';
import { installMockApi } from './support/fixtures';

for (const width of [1440, 390]) test(`live action threads preserve raw mail and update at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 900 });
  await installMockApi(page);
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers: [] } }));
  const source = { id: 'message-a', subject: 'Approve the package name', from: 'arm', mailbox: 'inbox', unread: true, timestamp: '2026-11-12T10:00:00Z' };
  let status = 'open';
  let fail = false;
  const writes: string[] = [];
  page.on('request', request => { if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()) && /\/mail\//.test(request.url())) writes.push(request.url()); });
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => {
    if (fail) return route.fulfill({ status: 503, json: { error: 'Provider unavailable' } });
    return route.fulfill({ json: { revision: status, status: 'ready', preparedAt: source.timestamp, checkedAt: source.timestamp,
      detail: 'Prepared', sources: [source], needsReview: [],
      threads: [{ id: 'stable-thread', title: 'Approve the public name', status, review: false, sourceIds: [source.id],
        context: 'The proposed name is waiting for human approval.', action: status === 'open' ? 'Confirm the public name.' : '', updatedAt: source.timestamp }] } });
  });
  await page.route('**/api/workbench/inbox/action-threads/sources/message-a', route => route.fulfill({ json: { source: { ...source, body: 'Original: please approve this name.' } } }));
  let analysisRequests = 0;
  await page.route('**/api/workbench/inbox/action-threads/analyze', route => {
    analysisRequests++;
    return route.fulfill({ status: 202, json: { accepted: true } });
  });
  await page.goto('/messaging');
  if (width < 640) {
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
  }
  await expect(page.getByRole('heading', { name: /Approve the public name/ })).toBeVisible();
  await page.getByText('Original messages (1)', { exact: true }).click();
  await page.getByText('Approve the package name', { exact: false }).click();
  await expect(page.getByText('Original: please approve this name.', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('action-threads.png') });
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Raw messages', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Raw messages', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Current action threads' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Action threads', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Approve the public name/ })).toBeVisible();
  expect(analysisRequests).toBe(0);
  status = 'resolved';
  await page.getByRole('button', { name: 'Analyze mail with AI', exact: true }).click();
  await expect(page.getByText('No project decisions waiting on you.')).toBeVisible();
  expect(analysisRequests).toBe(1);
  await page.getByLabel('Include thread history').check();
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
  fail = true;
  await page.getByRole('button', { name: 'Analyze mail with AI', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Showing the last prepared snapshot');
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('resolve a verified blocker before mailbox analysis finishes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockApi(page);
  const request = 'The remaining work requires an owner decision: choose the registry visibility.';
  const investigation = 'The investigation verified the existing package configuration. '.repeat(9);
  const blocker = { id: 'task-a', kind: 'blocked', subject: 'Choose package visibility', reason: investigation + request,
    priority: 'high', waitingSince: '2026-11-02', version: 'v1', dependents: 2 };
  let active = true;
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers: active ? [blocker] : [] } }));
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => route.fulfill({ json: {
    status: 'updating', detail: 'Checking earlier mail', threads: [], sources: [], needsReview: [] } }));
  await page.route('**/api/mail/threads/task-a?mailbox=inbox', route => route.fulfill({ status: 404, json: { error: 'Missing' } }));
  await page.route('**/api/mail/threads/task-a?mailbox=archive', route => route.fulfill({ json: {
    thread: { id: 'task-a', hierarchy: { nodes: [] } },
    messages: [{ id: 'archived', from: 'brain', subject: 'Registry request', body: 'Choose public or private.',
      timestamp: '2026-11-02T00:00:00Z' }],
  } }));
  await page.route('**/api/tasks/task-a', async route => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().headers()['x-coleo-expected-version']).toBe('v1');
    expect(route.request().postDataJSON().blockerDecision).toBe('Use the private registry.');
    active = false;
    await route.fulfill({json: {task: {id: 'task-a',status: 'pending'}}});
  });
  await page.goto('/messaging');
  await expect(page.getByText(request, { exact: true })).toBeVisible();
  await page.getByText('Original messages', { exact: true }).click();
  await page.getByText('Registry request', { exact: false }).click();
  await expect(page.getByText('Choose public or private.', { exact: true })).toBeVisible();
  await expect(page.getByText(investigation + request, { exact: true })).toBeHidden();
  await page.getByRole('button', {name:'Resolve blocker',exact:true}).click();
  await page.getByLabel('What decision allows this task to resume?').fill('Use the private registry.');
  await page.getByRole('button', {name:'Record decision and resume'}).click();
  await expect(page.getByText('Decision recorded. The task is back in the work queue.')).toBeVisible();
  await expect(page.getByRole('heading', {name:/Choose package visibility/})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('search, filter and step through decisions without losing a response on resize', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await installMockApi(page);
  const base = { priority: 'normal', waitingSince: '2026-12-10T13:00:00Z', version: 'v1', dependents: 0 };
  const notes = 'Tested the student form. '.repeat(20) + 'Signature accepted.';
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers: [
    { ...base, kind: 'approval', id: 'task-1', subject: 'Review the form', reason: notes },
    { ...base, kind: 'blocked', id: 'task-2', subject: 'Select package visibility [Catalog: abc-123]',
      reason: 'Choose a private registry.' },
    { ...base, kind: 'blocked', id: 'task-3', subject: 'Unlock staging', reason: 'Choose the next deploy window.' },
  ] } }));
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => route.fulfill({ json: {
    status: 'error', error: 'Could not validate mail.', threads: [], sources: [], needsReview: [],
  } }));
  await page.goto('/messaging');
  const inbox = page.getByRole('region', { name: 'Current action threads' });
  await expect(inbox.getByText(notes, { exact: true })).toBeVisible();
  await inbox.getByText('Mail analysis failed').click();
  await expect(inbox.getByText(/Could not validate mail/)).toBeVisible();
  await inbox.getByText('Mail analysis failed').click();
  await inbox.getByRole('button', { name: 'Blockers 2' }).click();
  await expect(inbox.getByText('abc-123')).toBeVisible();
  await inbox.getByRole('button', { name: 'Next decision' }).click();
  await expect(inbox.getByText('Choose the next deploy window.')).toBeVisible();
  await expect(inbox.getByRole('button', { name: 'Next decision' })).toBeDisabled();
  await inbox.getByRole('button', { name: 'Previous decision' }).click();
  const search = inbox.getByRole('searchbox', { name: 'Search decisions' });
  await search.fill('DEPLOY');
  await expect(inbox.getByRole('article')).toHaveCount(1);
  await expect(inbox.getByText('Choose the next deploy window.')).toBeVisible();
  await search.fill('task-1');
  await expect(inbox.getByText('No matching decisions.')).toBeVisible();
  await inbox.getByRole('button', { name: 'Approvals 1' }).click();
  await inbox.getByRole('button', { name: 'Request changes' }).click();
  const answer = inbox.getByLabel('Which changes are required?');
  await answer.fill('Check on a phone.');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(answer).toHaveValue('Check on a phone.');
  await expect(inbox.getByRole('button', { name: 'Next decision' })).toBeHidden();
  await inbox.getByRole('button', { name: 'Cancel' }).click();
  await inbox.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(inbox.getByRole('button', { name: 'All 3' })).toBeVisible();
});

test('queue cards distinguish the request source, reviewer and type of work', async ({ page }) => {
  await installMockApi(page);
  const stamp = '2026-12-10T10:00:00Z';
  const blocker = { priority: 'high', waitingSince: stamp, version: 'v1', dependents: 0, requestedBy: 'brain' };
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers: [
    { ...blocker, kind: 'approval', id: 'investigation', subject: 'Investigate Bug: Missing search field',
      resource: 'bug', reviewArm: 'Lyra', reason: 'Tests passed' },
    { ...blocker, kind: 'blocked', id: 'task-b', subject: 'Export reports', resource: 'task',
      reviewArm: 'Vega', reason: 'Choose format' },
  ] } }));
  const source = { mailbox: 'inbox', timestamp: stamp, from: 'Coleo Brain <brain@coleo.local>', unread: true };
  const thread = { status: 'open', updatedAt: stamp, action: '', context: '', review: false };
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => route.fulfill({ json: {
    status: 'ready', needsReview: [],
    sources: [
      { ...source, id: 'finding', subject: 'New finding', messageType: 'discovery', reportedBy: 'Altair' },
      { ...source, id: 'issue', subject: 'Issue', messageType: 'issues-found', from: 'arm@coleo.local' },
    ],
    threads: [
      { ...thread, id: 'a', title: 'Select a follow-up', sourceIds: ['issue', 'finding'], replySourceId: 'finding' },
      { ...thread, id: 'b', title: 'Resolve failure', sourceIds: ['issue'] },
    ],
  } }));
  const lookups: string[] = [];
  page.on('request', request => { if (request.url().includes('/discussions')) lookups.push(request.url()); });
  await page.goto('/messaging');
  const inbox = page.getByRole('region', { name: 'Current action threads' });
  const card = (subject: string) => inbox.getByRole('button', { name: new RegExp(subject) });
  await expect(card('Missing search field')).toContainText('Bug');
  await expect(card('Missing search field')).toContainText('Validated by Lyra');
  await expect(card('Export reports')).toContainText('Reviewed by Vega');
  await expect(card('Select a follow-up')).toContainText('Discovery');
  await expect(card('Select a follow-up')).toContainText('Brain');
  await expect(card('Select a follow-up')).toContainText('Arm · Altair');
  await expect(card('Resolve failure')).toContainText('Problem');
  await expect(card('Resolve failure')).toContainText('Arm');
  await inbox.getByRole('searchbox').fill('lyra');
  await expect(inbox.getByRole('article')).toHaveCount(1);
  expect(lookups).toEqual([]);
});

test('older servers look up only visible cards and ignore unrelated arm comments', async ({ page }) => {
  await installMockApi(page);
  const stamp = '2026-12-09T10:00:00Z';
  const blockers = Array.from({ length: 40 }, (_, index) => ({
    id: 'task-' + index, priority: 'normal', kind: 'blocked', waitingSince: stamp, version: 'v1', dependents: 0,
    subject: 'Package ' + index, reason: 'Choose visibility for package ' + index,
  }));
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers } }));
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => route.fulfill({ json: {
    status: 'ready', threads: [], sources: [], needsReview: [],
  } }));
  const lookups: string[] = [];
  await page.route('**/api/tasks/*/discussions?*', route => {
    lookups.push(route.request().url());
    return route.fulfill({ json: { discussions: [{ authorType: 'arm', authorId: 'Vega', createdAt: stamp,
      content: 'Blocked-task review from Vega: still blocked.\n\nReason: Choose visibility for package 0\n\nDetails' }] } });
  });
  await page.goto('/messaging');
  const cards = page.getByRole('region', { name: 'Current action threads' }).getByRole('article');
  await expect(cards.first()).toContainText('Reviewed by Vega');
  await expect(cards.nth(1)).not.toContainText('Vega');
  expect(lookups.length).toBeLessThan(blockers.length);
});

for (const width of [1280, 390]) test(`investigation reviews separate the report from the evidence at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await installMockApi(page);
  const stamp = '2026-12-10T10:00:00Z';
  const report = 'The editor remains open after pressing Escape.';
  const steps = width === 390 ? 'Home → Open the form → Press Escape' : 'Open the form and press Escape.';
  const description = steps + (width === 390 ? ' → ' : ' ') + report;
  const notes = 'Validated bug-1797311269781-ed2b. I reproduced the problem on a phone. Escape worked on desktop. I could not verify Safari. Commit abc12345.';
  const current = {
    id: 'bug-investigate-1', resource: 'bug', kind: 'approval', version: stamp, waitingSince: stamp,
    subject: 'Investigate Bug: Editor keyboard handling', reason: notes, priority: 'high', dependents: 0, reviewArm: 'Lyra',
  };
  const other = { ...current, id: 'bug-investigate-2', reason: 'I could not reproduce this bug.', subject: 'Investigate Bug: Lost focus' };
  await page.route('**/api/workbench/inbox/blockers', route => route.fulfill({ json: { blockers: [current, other] } }));
  await page.route('**/api/workbench/inbox/action-threads/snapshot', route => route.fulfill({ json: {
    status: 'ready', threads: [], sources: [], needsReview: [],
  } }));
  const screenshot = '/uploads/example/content?token=test';
  const worker = '/uploads/worker/content?token=test';
  await page.route('**/api/tasks/bug-investigate-*', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill({ json: { task: {
      id, updatedAt: id === current.id ? stamp : 'newer',
      description: `**Bug Details:**\n- Description: ${description}\nMore context.\n- Source: arm_reported`,
      metadata: {
        completion: { summary: 'Checked both breakpoints.', screenshotPath: worker },
        humanReview: { screenshotPath: width === 390 ? screenshot : 'https://external.example/image.png' },
      },
    } } });
  });
  await page.route('**/uploads/*/content?token=test', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'),
  }));
  let commentRequests = 0;
  await page.route('**/api/tasks/bug-investigate-*/discussions?*', route => {
    commentRequests++;
    const comment = { authorType: 'arm', authorName: 'Lyra', createdAt: stamp, screenshotPath: width === 390 ? undefined : screenshot,
      content: 'Task validated and approved by Lyra\n\nNotes:\n' + notes };
    return route.fulfill({ json: { discussions: [comment, { ...comment, screenshotPath: 'https://external.example/image.png',
      content: 'Task validated and approved by Lyra\n\nNotes:\n' + other.reason }] } });
  });
  await page.goto('/messaging');
  const inbox = page.getByRole('region', { name: 'Current action threads' });
  await expect(inbox.getByRole('heading', { name: 'Did the arm reproduce this bug?' })).toBeVisible();
  await expect(inbox.getByRole('button', { name: /Editor keyboard handling/ })).toContainText(report);
  const brief = inbox.locator('.review-brief');
  await expect(brief.locator('.review-steps')).toContainText(steps);
  await expect(brief.getByText(/I reproduced the problem on a phone\./).first()).toBeVisible();
  await expect(brief.getByText(/I could not verify Safari/).first()).toBeVisible();
  await expect(brief.getByRole('img', { name: 'Worker screenshot' })).toHaveAttribute('src', new URL(worker, page.url()).href);
  await expect(brief.getByRole('img', { name: 'Reviewer screenshot' })).toHaveAttribute('src', new URL(screenshot, page.url()).href);
  await expect(brief.getByRole('img')).toHaveCount(2);
  expect(commentRequests).toBe(width === 390 ? 0 : 1);
  await expect(brief.getByText(notes, { exact: true })).toBeHidden();
  await brief.getByText('Full review and task details').click();
  await expect(brief.getByText(notes, { exact: true })).toBeVisible();
  await expect(brief.getByText('Checked both breakpoints.')).toBeVisible();
  await expect(brief.getByText(/More context/).last()).toBeVisible();
  await expect(inbox.getByRole('button', { name: 'Approve findings' })).toBeVisible();
  await inbox.getByRole('button', { name: /Lost focus/ }).click();
  await expect(brief.getByText(other.reason, { exact: true }).first()).toBeVisible();
  await expect(brief.getByText(/editor remains open/)).toHaveCount(0);
  await expect(brief.getByRole('img')).toHaveCount(0);
  await inbox.getByRole('button', { name: 'Request changes' }).click();
  await expect(inbox.getByLabel('What evidence or follow-up do you need?')).toBeVisible();
  await expect(inbox.getByRole('button', { name: 'Send changes' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
