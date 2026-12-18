import { expect, test } from '@playwright/test';
import { installMockApi } from './support/fixtures';

test('a new goal opens an unsaved draft and keeps the original revision for Save', async ({ page }) => {
  await installMockApi(page);
  const canonicalPlan = { path: '.project/plan.md', content: '# Portal rollout', contentHash: 'original', size: 16, modifiedAt: new Date().toISOString() };
  await page.route('**/api/project-setup/plan', route => route.fulfill({ json: {
    required: false, completed: true, canonicalPlan, canonicalTaskCount: 0, taskCount: 0,
    projectDocuments: [canonicalPlan], projectTree: [canonicalPlan.path], candidates: [], defaultContent: '',
  } }));
  const goal = 'Run a staffing study instead.';
  const draft = '# Staffing study\n\n## Phase 1: Interviews\n### Deliverables\n- [ ] Recruit participants\n';
  await page.route('**/api/project-setup/draft', route => {
    expect(route.request().postDataJSON()).toEqual({ goal, content: '# Unsaved portal notes' });
    return route.fulfill({ json: { draft } });
  });
  let saves = 0;
  await page.route('**/api/project-setup/file', route => {
    saves++;
    expect(route.request().postDataJSON()).toMatchObject({ expectedHash: 'original', content: draft });
    return route.fulfill({ json: { file: { ...canonicalPlan, content: draft, contentHash: 'new' } } });
  });
  await page.goto('/setup');
  const editor = page.getByRole('textbox', { name: 'Markdown file content' });
  await editor.fill('# Unsaved portal notes');
  await page.getByRole('button', { name: 'Re-draft Plan', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('What should change?').selectOption('new');
  await expect(dialog.getByRole('button', { name: 'Create draft' })).toBeDisabled();
  await dialog.getByLabel('Current goal').fill(goal);
  await dialog.getByRole('button', { name: 'Create draft' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor).toHaveValue(draft);
  expect(saves).toBe(0);
  await page.getByRole('button', { name: 'Save & check', exact: true }).click();
  await expect.poll(() => saves).toBe(1);
});

for (const accepted of [false, true]) {
  test(`saving shows the Brain's ${accepted ? 'approval' : 'blocker'} in the editor`, async ({ page }) => {
    await installMockApi(page);
    const canonicalPlan = { path: '.project/plan.md', content: '# Plan', contentHash: 'original', size: 6, modifiedAt: new Date().toISOString() };
    await page.route('**/api/project-setup/plan', route => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 0, taskCount: 0,
      projectDocuments: [canonicalPlan], projectTree: [canonicalPlan.path], candidates: [], defaultContent: '',
    } }));
    await page.route('**/api/project-setup/file', route => route.fulfill({ json: {
      file: { ...canonicalPlan, content: route.request().postDataJSON().content, contentHash: 'updated' }, evaluationId: 'this-save',
    } }));
    let finish = false;
    await page.route('**/api/project-setup/evaluations/this-save', route => route.fulfill({ json: finish
      ? { status: accepted ? 'completed' : 'failed', error: accepted ? null : 'Plan validation failed: identify the verification owner.' }
      : { status: 'processing', error: null } }));
    await page.goto('/setup');
    const editor = page.getByRole('textbox', { name: 'Markdown file content' });
    await editor.fill('# Revised plan');
    await page.getByRole('button', { name: 'Save & check', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Brain is evaluating your changes');
    await page.keyboard.press('Escape');
    await expect(dialog.getByRole('button', { name: 'Return to editor' })).toBeDisabled();
    finish = true;
    await expect(dialog).toContainText(accepted ? 'Plan ready' : 'identify the verification owner');
    await dialog.getByRole('button', { name: accepted ? 'Done' : 'Return to editor' }).click();
    await expect(editor).toHaveValue('# Revised plan');
  });
}

test('Tasks previews omissions and only cancels the selected task', async ({ page }) => {
  await installMockApi(page);
  const manual = { id: 'unrelated', subject: 'Maintain the existing service', source: 'manual', status: 'pending', active: false };
  const omitted = { ...manual, id: 'old', subject: 'Retire this milestone', source: 'plan' };
  const working = { ...manual, id: 'working', subject: 'Work already claimed', active: true, status: 'claimed' };
  let writes = 0;
  await page.route('**/api/project-setup/task-changes', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: {
      revision: 'observed', added: [], matching: [], missing: [], omitted: [manual, omitted, working],
      active: [working], deleteCount: 3, preserveCount: 2, rebuildCount: 1,
    } });
    writes++;
    expect(route.request().postDataJSON()).toEqual({ revision: 'observed', replace: false, addMissing: false, retireIds: ['old'] });
    return route.fulfill({ json: { createdCount: 0, deletedCount: 0, cancelledCount: 1, preservedCompletedCount: 2 } });
  });
  await page.goto('/tasks?plan=review');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Apply selected changes' })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: /Work already claimed/ })).toBeDisabled();
  await expect(dialog.getByRole('checkbox', { name: /Maintain the existing service/ })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: /Retire this milestone/ }).check();
  await dialog.getByRole('button', { name: 'Apply selected changes' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Added 0 tasks and cancelled 1.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Review task changes' })).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Replace unfinished tasks…' }).click();
  const reset = page.getByRole('dialog', { name: 'Replace unfinished tasks' });
  await expect(reset).toContainText('Permanently delete 3');
  await expect(reset).toContainText('keep 2 completed tasks');
  await expect(reset).toContainText('Work already claimed');
  await expect(reset.getByRole('button', { name: 'Replace unfinished tasks' })).toBeDisabled();
  expect(writes).toBe(1);
});

for (const unsavedEdits of [false, true]) {
  test(`retries a failed linked file ${unsavedEdits ? 'with unsaved edits' : 'without changing the URL'}`, async ({ page }) => {
    await installMockApi(page);
    await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
    const canonicalPlan = {
      path: '.project/plan.md', content: '# Plan\n', contentHash: 'original', size: 7,
      modifiedAt: new Date().toISOString(),
    };
    const linkedFile = { ...canonicalPlan, path: '.project/decisions/review.md', content: '# Linked decision\n' };
    await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
      projectDocuments: [canonicalPlan, linkedFile], projectTree: [canonicalPlan.path, linkedFile.path],
      candidates: [], defaultContent: '',
    } }));
    let requests = 0;
    await page.route('**/api/project-setup/file?*', (route) => {
      requests += 1;
      return route.fulfill(requests === 1
        ? { status: 503, json: { error: 'Temporary file outage' } }
        : { json: { file: linkedFile } });
    });
    await page.goto(`/setup?file=${encodeURIComponent(linkedFile.path)}`);
    const editor = page.getByRole('textbox');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Temporary file outage');
    await expect(editor).toHaveValue(canonicalPlan.content);
    const originalUrl = page.url();
    if (unsavedEdits) {
      await editor.fill('# Edits made after the outage\n');
      const confirmation = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.message()).toContain('Discard your unsaved edits');
        await dialog.dismiss();
      });
      await Promise.all([confirmation, alert.getByRole('button', { name: 'Retry opening file' }).click()]);
      await expect(editor).toHaveValue('# Edits made after the outage\n');
      expect(requests).toBe(1);
      page.once('dialog', (nextDialog) => void nextDialog.accept());
    }
    await alert.getByRole('button', { name: 'Retry opening file' }).click();
    await expect(editor).toHaveValue(linkedFile.content);
    await expect(alert).toHaveCount(0);
    expect(page.url()).toBe(originalUrl);
    expect(requests).toBe(2);
  });
}

for (const saveSucceeds of [false, true]) {
  test(`a cancelled retry stays consumed after a ${saveSucceeds ? 'successful' : 'failed'} save`, async ({ page }) => {
    await installMockApi(page);
    await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
    const canonicalPlan = {
      path: '.project/plan.md', content: '# Plan\n', contentHash: 'original', size: 7,
      modifiedAt: new Date().toISOString(),
    };
    const linkedFile = { ...canonicalPlan, path: 'linked.md' };
    await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
      projectDocuments: [canonicalPlan, linkedFile], projectTree: [canonicalPlan.path, linkedFile.path],
      candidates: [], defaultContent: '',
    } }));
    let linkedRequests = 0;
    await page.route('**/api/project-setup/file?*', (route) => {
      linkedRequests += 1;
      return route.fulfill({ status: 503, json: { error: 'Temporary file outage' } });
    });
    await page.route('**/api/project-setup/file', (route) => route.fulfill(saveSucceeds
      ? { json: { file: { ...canonicalPlan, content: '# Unsaved edits\n', contentHash: 'saved' } } }
      : { status: 409, json: { error: 'File changed on disk' } }));
    await page.goto(`/setup?file=${encodeURIComponent(linkedFile.path)}`);
    const editor = page.getByRole('textbox');
    const retryButton = page.getByRole('button', { name: 'Retry opening file' });
    await expect(retryButton).toBeVisible();
    await editor.fill('# Unsaved edits\n');
    let confirmations = 0;
    page.on('dialog', async (dialog) => {
      confirmations += 1;
      await dialog.dismiss();
    });
    await retryButton.click();
    await expect.poll(() => confirmations).toBe(1);
    await page.getByRole('button', { name: 'Save & check', exact: true }).click();
    if (saveSucceeds) await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    else await expect(page.getByRole('alert')).toHaveText('File changed on disk');
    await editor.fill('# Further edits\n');
    await expect(editor).toHaveValue('# Further edits\n');
    expect(confirmations).toBe(1);
    expect(linkedRequests).toBe(1);
  });
}

for (const staleFailure of [false, true]) {
  test(`a superseded same-path ${staleFailure ? 'failure' : 'success'} cannot overwrite tree navigation`, async ({ page }) => {
    await installMockApi(page);
    await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
    const canonicalPlan = {
      path: '.project/plan.md', content: '# Plan\n', contentHash: 'original', size: 7,
      modifiedAt: new Date().toISOString(),
    };
    const linkedFile = { ...canonicalPlan, path: 'linked.md', content: '# Latest file\n' };
    await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
      projectDocuments: [canonicalPlan, linkedFile], projectTree: [canonicalPlan.path, linkedFile.path],
      candidates: [], defaultContent: '',
    } }));
    await page.route('**/api/project-setup/documents', route => route.fulfill({ json: {
      projectDocuments: [], projectTree: [canonicalPlan.path, linkedFile.path],
    } }));
    let requests = 0;
    let finishFirst!: () => void;
    const pendingFirst = new Promise<void>((resolve) => { finishFirst = resolve; });
    await page.route('**/api/project-setup/file?*', async (route) => {
      requests += 1;
      if (requests === 1) {
        await pendingFirst;
        await route.fulfill(staleFailure
          ? { status: 503, json: { error: 'Stale file outage' } }
          : { json: { file: { ...linkedFile, content: '# Stale file\n' } } });
      } else await route.fulfill({ json: { file: linkedFile } });
    });
    await page.goto(`/setup?file=${encodeURIComponent(linkedFile.path)}`);
    await expect.poll(() => requests).toBe(1);
    await page.getByRole('treeitem', { name: 'linked.md', exact: true }).click();
    const editor = page.getByRole('textbox');
    await expect(editor).toHaveValue(linkedFile.content);
    const staleResponse = page.waitForResponse((response) => response.url().includes('/project-setup/file?'));
    finishFirst();
    await (await staleResponse).finished();
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(editor).toHaveValue(linkedFile.content);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Retry opening file' })).toHaveCount(0);
    expect(requests).toBe(2);
  });
}

for (const openAnotherFile of [false, true]) {
  test(`unrelated save errors do not retry a failed deep link ${openAnotherFile ? 'after tree navigation' : 'in the current file'}`, async ({ page }) => {
    await installMockApi(page);
    await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
    const canonicalPlan = {
      path: '.project/plan.md', content: '# Plan\n', contentHash: 'original', size: 7,
      modifiedAt: new Date().toISOString(),
    };
    const linkedFile = { ...canonicalPlan, path: '.project/decisions/review.md' };
    const otherFile = { ...canonicalPlan, path: 'notes.md', content: '# Notes\n' };
    await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
      projectDocuments: [canonicalPlan, linkedFile, otherFile],
      projectTree: [canonicalPlan.path, linkedFile.path, otherFile.path], candidates: [], defaultContent: '',
    } }));
    await page.route('**/api/project-setup/documents', route => route.fulfill({ json: {
      projectDocuments: [], projectTree: [canonicalPlan.path, linkedFile.path, otherFile.path],
    } }));
    let linkedRequests = 0;
    await page.route('**/api/project-setup/file?*', (route) => {
      if (new URL(route.request().url()).searchParams.get('path') === otherFile.path) {
        return route.fulfill({ json: { file: otherFile } });
      }
      linkedRequests += 1;
      return route.fulfill({ status: 503, json: { error: 'Temporary file outage' } });
    });
    await page.route('**/api/project-setup/file', (route) => route.fulfill({
      status: 409, json: { error: 'File changed on disk' },
    }));
    await page.goto(`/setup?file=${encodeURIComponent(linkedFile.path)}`);
    const originalUrl = page.url();
    const editor = page.getByRole('textbox');
    const retryButton = page.getByRole('button', { name: 'Retry opening file' });
    await expect(retryButton).toBeVisible();
    if (openAnotherFile) {
      await page.getByRole('treeitem', { name: 'notes.md', exact: true }).click();
      await expect(editor).toHaveValue(otherFile.content);
      await expect(retryButton).toHaveCount(0);
    }
    await editor.fill('# Unsaved edits\n');
    await page.getByRole('button', { name: openAnotherFile ? 'Save' : 'Save & check', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('File changed on disk');
    await expect(retryButton).toHaveCount(0);
    await expect(editor).toHaveValue('# Unsaved edits\n');
    expect(page.url()).toBe(originalUrl);
    expect(linkedRequests).toBe(1);
  });
}

test('a cancelled deep link opens after the current document is saved', async ({ page }) => {
  await installMockApi(page);
  await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
  const canonicalPlan = {
    path: '.project/plan.md', content: '# Plan\n', contentHash: 'original', size: 7,
    modifiedAt: new Date().toISOString(),
  };
  const linkedFile = { ...canonicalPlan, path: '.project/decisions/review.md', content: '# Linked decision\n' };
  await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
    required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
    projectDocuments: [canonicalPlan, linkedFile], projectTree: [canonicalPlan.path, linkedFile.path],
    candidates: [], defaultContent: '',
  } }));
  let linkedRequests = 0;
  await page.route('**/api/project-setup/file?*', (route) => {
    linkedRequests += 1;
    return route.fulfill({ json: { file: linkedFile } });
  });
  await page.route('**/api/project-setup/file', (route) => {
    const input = route.request().postDataJSON() as { content: string };
    return route.fulfill({ json: { file: { ...canonicalPlan, content: input.content, contentHash: 'saved' } } });
  });
  await page.goto('/setup');
  const editor = page.getByRole('textbox');
  await expect(editor).toHaveValue(canonicalPlan.content);
  await editor.fill('# Unsaved plan\n');
  const confirmation = page.waitForEvent('dialog');
  await page.evaluate((path) => {
    window.history.pushState({}, '', `/setup?file=${encodeURIComponent(path)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, linkedFile.path);
  const dialog = await confirmation;
  expect(dialog.message()).toContain('Discard your unsaved edits');
  await dialog.dismiss();
  await expect(editor).toHaveValue('# Unsaved plan\n');
  expect(linkedRequests).toBe(0);
  await page.getByRole('button', { name: 'Save & check', exact: true }).click();
  await expect(editor).toHaveValue(linkedFile.content);
  expect(linkedRequests).toBe(1);
});

for (const outcome of ['success', 'fallback', 'error'] as const) {
  test(`plan preparation progress and ${outcome} result`, async ({ page }, testInfo) => {
    await installMockApi(page);
    await page.addInitScript(() => localStorage.setItem('coleo_project_setup_help_dismissed', 'true'));
    const canonicalPlan = {
      path: '.project/plan.md', content: '# Plan\n\n## Phase 1: Foundation\n\n### Tasks\n- [ ] Build accounts\n',
      contentHash: 'original', size: 80, modifiedAt: new Date().toISOString(),
    };
    await page.route('**/api/project-setup/plan', (route) => route.fulfill({ json: {
      required: false, completed: true, canonicalPlan, canonicalTaskCount: 1, taskCount: 0,
      projectDocuments: [canonicalPlan], projectTree: ['.project/plan.md'], candidates: [], defaultContent: '',
    } }));
    let requests = 0;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    await page.route('**/api/project-setup/draft', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ content: canonicalPlan.content, mode: 'refine' });
      requests += 1;
      await pending;
      await route.fulfill(outcome === 'error'
        ? { status: 500, json: { error: 'Draft unavailable' } }
        : { json: { draft: '# Revised draft',
          ...(outcome === 'fallback' ? { warning: 'Plan formatter timed out' } : {}),
        } });
    });
    await page.goto('/setup');
    await page.getByRole('button', { name: 'Re-draft Plan', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Re-draft Plan', exact: true })).toBeVisible();
    await expect(dialog.getByRole('progressbar')).toHaveCount(0);
    await expect(dialog).toContainText('Your saved plan and task queue stay unchanged.');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(requests).toBe(0);
    await page.getByRole('button', { name: 'Re-draft Plan', exact: true }).click();
    await dialog.getByRole('button', { name: 'Create draft', exact: true }).click();
    await expect.poll(() => requests).toBe(1);
    await expect(dialog.getByRole('heading', { name: 'Drafting plan' })).toBeVisible();
    await expect(dialog.getByRole('progressbar')).toBeVisible();
    await expect(dialog.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    await expect(dialog.getByText(/dependency order/)).toBeVisible();
    await expect(dialog.getByLabel('Elapsed time')).not.toHaveText('0:00 elapsed');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    if (outcome === 'success') {
      await page.screenshot({ path: testInfo.outputPath('preparing-tasks.png') });
      await page.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.setAttribute('data-theme', 'dark'); });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
      await page.screenshot({ path: testInfo.outputPath('preparing-tasks-narrow-dark.png') });
    }
    finish();
    await expect(dialog.getByRole('progressbar')).toHaveCount(0);
    if (outcome === 'error') {
      await expect(dialog.getByRole('alert')).toHaveText('Draft unavailable');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByLabel('Markdown file content')).toHaveValue(canonicalPlan.content);
    } else {
      await expect(page.getByLabel('Markdown file content')).toHaveValue('# Revised draft');
      await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
      if (outcome === 'fallback') await expect(page.getByText(/Draft used local formatting/)).toBeVisible();
      page.once('dialog', d => void d.accept());
    }
    const templatePath = '.coleo/src/brain/templates/plan-evaluation-system-prompt.jinja';
    await page.route('**/api/project-setup/config', route => route.fulfill({ json: { projectTree: [templatePath] } }));
    await page.route('**/api/project-setup/file?*', (route) => route.fulfill({ json: {
      file: { ...canonicalPlan, path: templatePath, content: 'Preserve all requirements while organizing the plan.' },
    } }));
    await page.getByRole('button', { name: 'Re-draft Plan', exact: true }).click();
    await dialog.getByRole('button', { name: 'Draft instructions', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Jinja file content' })).toHaveValue('Preserve all requirements while organizing the plan.');
    expect(requests).toBe(1);
  });
}
