import { expect, open, test } from './fixtures';

/*
  PLAN-01 / PLAN-02: a content plan's status is shown as a badge with what it
  means, on the plan page and the list. It is read-only: the API allows any
  move from any status, and which moves the product allows is a Product Owner
  decision (audit PO-04 / PO-12), so no status menu is offered.
*/
test('the plan page shows the status and its meaning, with no control to change it', async ({ page }) => {
  await open(page, '/content-plans/plan-1');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Plan status' }) });
  await expect(card.getByText('Client Review', { exact: true })).toBeVisible();
  await expect(card.getByText('Shared with the client, waiting for their answer.')).toBeVisible();
  await expect(card.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByLabel('Set status')).toHaveCount(0);
});

test('the list shows each plan status as a badge, and a new plan starts as a draft', async ({ page }) => {
  await open(page, '/content-plans');
  await expect(page.getByRole('row', { name: /June Growth Content Plan/ }).getByText('Client Review', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByLabel('Plan title').fill('July plan');
  await page.getByLabel('Goal').fill('Grow the launch audience');
  await page.getByRole('button', { name: 'Create plan' }).click();
  await expect(page.getByRole('row', { name: /July plan/ }).getByText('Draft', { exact: true })).toBeVisible();
});
