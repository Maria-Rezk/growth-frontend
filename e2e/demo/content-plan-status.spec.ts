import type { Page } from '@playwright/test';
import { expect, open, test } from './fixtures';

/*
  PO-04 (approved 3 Dec 2026): the agency records a content plan's lifecycle
  along a fixed map — forward one step, back one step, Archive from anywhere,
  Archived → Draft to reopen. There is no free status menu. The signed-in demo
  user is a platform admin, so the plan-editor controls are shown.

  Demo seed: plan-1 "June Growth Content Plan" is in Client review.
*/
const statusCard = (page: Page) => page.locator('.card', { has: page.getByRole('heading', { name: 'Plan status' }) });
const moves = (page: Page) => statusCard(page).getByRole('group', { name: 'Move this plan' }).getByRole('button');

test('the plan page offers only the moves the lifecycle allows from Client review, never a free status menu', async ({ page }) => {
  await open(page, '/content-plans/plan-1');
  const card = statusCard(page);
  await expect(card.getByText('Client Review', { exact: true })).toBeVisible();
  await expect(card.getByText('Shared with the client, waiting for their answer.')).toBeVisible();
  await expect(card.getByRole('combobox')).toHaveCount(0);
  await expect(moves(page)).toHaveText(['Record client approval', 'Back to internal review', 'Archive']);
});

test('recording the client approval asks first, then offers only the moves from Approved', async ({ page }) => {
  await open(page, '/content-plans/plan-1');
  await moves(page).filter({ hasText: 'Record client approval' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Record that the client agreed');
  await dialog.getByRole('button', { name: 'Record approval' }).click();
  await expect(statusCard(page).getByText('Approved', { exact: true })).toBeVisible();
  await expect(moves(page)).toHaveText(['Back to client review', 'Archive']);
});

test('a new plan starts as a draft and moves forward one step at a time', async ({ page }) => {
  await open(page, '/content-plans');
  await expect(page.getByRole('row', { name: /June Growth Content Plan/ }).getByText('Client Review', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByLabel('Plan title').fill('July plan');
  await page.getByLabel('Goal').fill('Grow the launch audience');
  await page.getByRole('button', { name: 'Create plan' }).click();
  await expect(page.getByRole('row', { name: /July plan/ }).getByText('Draft', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'July plan' }).click();
  // From Draft there is no way straight to the client.
  await expect(moves(page)).toHaveText(['Send to internal review', 'Archive']);
  await moves(page).filter({ hasText: 'Send to internal review' }).click();
  await expect(statusCard(page).getByText('Internal Review', { exact: true })).toBeVisible();

  await moves(page).filter({ hasText: 'Share with the client' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('moves to Client review: shared with the client and waiting for their answer');
  await dialog.getByRole('button', { name: 'Share with the client' }).click();
  await expect(statusCard(page).getByText('Client Review', { exact: true })).toBeVisible();
});

test('an archived plan can only be reopened as a draft', async ({ page }) => {
  await open(page, '/content-plans/plan-1');
  await moves(page).filter({ hasText: 'Archive' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect(statusCard(page).getByText('Archived', { exact: true })).toBeVisible();
  await expect(moves(page)).toHaveText(['Reopen as draft']);
});
