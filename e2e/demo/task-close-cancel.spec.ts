import { expect, open, test } from './fixtures';

/*
  PO-02 (approved 3 Dec 2026): a task with an approver is closed by the
  approver's Approve, never by picking Done; without an approver, Done stays.
  (Who may cancel is covered in unit tests: the demo user is a platform admin,
  who always may.)

  Demo seed: task-2 is In progress with an approver; task-3 is To do with none.
*/
test('with an approver, the status control does not offer Done and says how the task closes', async ({ page }) => {
  await open(page, '/tasks/task-2');
  const status = page.locator('#task-status');
  await expect(status).toBeVisible();
  await expect(status.locator('option')).not.toContainText(['Done']);
  await expect(status.locator('option', { hasText: 'Canceled' })).toHaveCount(1);
  await expect(page.getByText(/Done comes from .*approval/)).toBeVisible();
});

test('without an approver, Done is still offered', async ({ page }) => {
  await open(page, '/tasks/task-3');
  await expect(page.locator('#task-status').locator('option', { hasText: 'Done' })).toHaveCount(1);
});
