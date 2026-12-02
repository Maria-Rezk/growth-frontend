import { expect, open, test } from './fixtures';

/*
  UX-02: a task moved on its own page must not still read "To do / Start" on
  My work. My work's cache lives outside the client's task keys, and the task
  page's actions refreshed only the client's task lists, so within the cache's
  fresh window (45 s) My work kept offering Start on a task already in
  progress — a press that the API then refuses.
*/
test('a status change on the task page shows on My work at once', async ({ page }) => {
  await open(page, '/my-work');
  const row = page.locator('main').getByRole('listitem').filter({ hasText: 'Prepare monthly report notes' });
  await expect(row.getByRole('button', { name: 'Start' })).toBeVisible();

  await row.getByRole('button', { name: 'Prepare monthly report notes' }).click();
  await expect(page).toHaveURL(/\/tasks\/task-3$/);
  await page.getByLabel('Status').selectOption('IN_PROGRESS');
  await expect(page.getByLabel('Status')).toHaveValue('IN_PROGRESS');

  await page.goBack();
  await expect(page).toHaveURL(/\/my-work$/);
  await expect(row.getByText('In Progress')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Start' })).toHaveCount(0);
});
