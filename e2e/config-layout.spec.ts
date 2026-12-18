import { expect, test } from '@playwright/test';
import { installMockApi } from './support/fixtures';

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`Plan file browser stays contained at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await installMockApi(page, { layoutMode: 'golden' });
    await page.addInitScript(() => {
      localStorage.setItem('coleo_project_setup_help_dismissed', 'true');
      localStorage.setItem('coleo-theme', 'dark');
    });
    const plan = { path: '.project/plan.md', content: '# Project plan\n\nBuild a better workspace.\n', contentHash: 'plan', size: 48, modifiedAt: '2026-11-08T12:00:00Z' };
    const documents = Array.from({ length: 6 }, (_, index) => ({ ...plan,
      path: `.project/decisions/000${index + 1}-component-package-boundaries-and-workspace-layout.md`, recentlyChanged: true }));
    const paths = [plan.path, ...documents.map(document => document.path), 'project.toml',
      ...Array.from({ length: 1790 }, (_, index) => `src/modules/module-${index}/implementation.ts`)];
    await page.route('**/api/project-setup/plan', route => route.fulfill({ json: {
      canonicalPlan: plan, defaultContent: '',
    } }));
    await page.route('**/api/project-setup/documents', route => route.fulfill({ json: {
      projectDocuments: [plan, ...documents], projectTree: paths,
    } }));
    await page.route('**/api/project-setup/file?*', route => route.fulfill({ json: { file: {
      ...plan, path: new URL(route.request().url()).searchParams.get('path'),
    } } }));
    await page.goto('/plan');
    const sidebar = page.getByRole('complementary', { name: 'File browser' });
    await expect(sidebar.getByRole('tab', { name: 'Files', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('textbox', { name: 'Markdown file content' })).toHaveValue(plan.content);
    const content = await sidebar.locator('.setup-browser-content').boundingBox();
    const footer = await sidebar.locator('footer').boundingBox();
    expect(content!.y + content!.height).toBeLessThanOrEqual(footer!.y + 1);
    await expect(sidebar.locator('.setup-file-tree-container')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('config-files.png'), fullPage: true });
    await sidebar.getByRole('tab', { name: 'Recently changed' }).click();
    await expect(sidebar.locator('.setup-file-tree-container')).toHaveCount(0);
    await expect(sidebar.getByLabel('Recently changed project documents')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('config-recent.png'), fullPage: true });
    await sidebar.getByRole('tab', { name: 'Files', exact: true }).click();
    await sidebar.getByRole('searchbox', { name: 'Find a file' }).fill('project.toml');
    await expect(sidebar.getByLabel('Matching files').getByRole('button')).toHaveCount(1);
    await sidebar.getByLabel('Matching files').getByRole('button').click();
    await expect(page.getByRole('textbox', { name: 'TOML file content' })).toBeVisible();
    await sidebar.getByRole('searchbox', { name: 'Find a file' }).fill('no-such-file');
    await expect(sidebar.getByText('No files match your search.')).toBeVisible();
    await sidebar.getByRole('button', { name: 'Clear file search' }).click();
    expect(await page.locator('.setup-page-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

for (const width of [1440, 390]) {
  test(`Config opens and saves without any project reads at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await installMockApi(page, { layoutMode: 'golden' });
    const file = { path: '.coleo/config.toml', content: '[brain]', contentHash: 'config-revision',
      size: 7, modifiedAt: '2026-12-18T12:00:00Z' };
    const projectRequests: string[] = [];
    await page.route('**/api/project-setup**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/project-setup/config') {
        return route.fulfill({ json: { projectTree: ['.coleo/arms/default.toml', file.path, '.coleo/src/brain/templates/plan.jinja'] } });
      }
      if (url.pathname === '/api/project-setup/file') {
        if (route.request().method() === 'PUT') {
          const body = route.request().postDataJSON();
          expect(body).toMatchObject({ path: file.path, content: '[brain]\n# Edited', expectedHash: file.contentHash });
          return route.fulfill({ json: { file: { ...file, content: body.content, contentHash: 'next' } } });
        }
        expect(url.searchParams.get('path')).toBe(file.path);
        return route.fulfill({ json: { file } });
      }
      projectRequests.push(url.pathname);
      return route.fulfill({ status: 500, body: 'Request failed' });
    });
    await page.goto('/config');
    const editor = page.getByRole('textbox', { name: 'TOML file content' });
    await expect(editor).toHaveValue(file.content);
    await expect(page.getByRole('heading', { name: 'Config', exact: true })).toBeVisible();
    await expect(page.getByText('Re-draft Plan', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Create plan', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('config.png') });
    await editor.fill('[brain]\n# Edited');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(save).toBeDisabled();
    expect(projectRequests).toEqual([]);
    expect(await page.locator('.setup-page-shell').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

test('Plan distinguishes a failed read from a missing plan and preserves edits across file list retries', async ({ page }) => {
  await installMockApi(page);
  let reads = 0;
  let planUnavailable = true;
  let listingUnavailable = true;
  await page.route('**/api/project-setup/plan', route => {
    reads += 1;
    return route.fulfill(planUnavailable
      ? { status: 500, body: 'Request failed' }
      : { json: { canonicalPlan: null, defaultContent: '# Project Plan' } });
  });
  await page.route('**/api/project-setup/documents', route => route.fulfill(listingUnavailable
    ? { status: 503, json: { error: 'Command timed out' } }
    : { json: { projectTree: ['README.md'], projectDocuments: [] } }));
  await page.goto('/plan');
  await expect(page.getByText(/read .project\/plan.md.*HTTP 500/)).toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Markdown file content' });
  await expect(editor).toHaveCount(0);
  planUnavailable = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(editor).toHaveValue('# Project Plan');
  await editor.fill('# Keep my draft');
  await expect(page.getByRole('button', { name: 'Retry file list' })).toBeVisible();
  const readsBeforeRetry = reads;
  listingUnavailable = false;
  await page.getByRole('button', { name: 'Retry file list' }).click();
  await expect(page.getByRole('treeitem', { name: 'README.md', exact: true })).toBeVisible();
  await expect(editor).toHaveValue('# Keep my draft');
  expect(reads).toBe(readsBeforeRetry);
});

test('an existing setup bookmark for a template opens Config directly', async ({ page }) => {
  await installMockApi(page);
  const path = '.coleo/src/brain/templates/plan.jinja';
  await page.route('**/api/project-setup/config', route => route.fulfill({ json: {
    projectTree: ['.coleo/config.toml', path],
  } }));
  await page.route('**/api/project-setup/file?*', route => {
    expect(new URL(route.request().url()).searchParams.get('path')).toBe(path);
    return route.fulfill({ json: { file: {
      path, content: 'Review {{ plan }}', contentHash: 'template', size: 17, modifiedAt: '2026-12-18T12:00:00Z',
    } } });
  });
  await page.goto(`/setup?file=${encodeURIComponent(path)}`);
  await expect(page.getByRole('heading', { name: 'Config', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Jinja file content' })).toHaveValue('Review {{ plan }}');
});
