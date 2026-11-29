import type { Page } from '@playwright/test';
import { expect, open, test } from './fixtures';

/*
  The Link field of task attachments: web addresses with or without a scheme
  are saved (sent as https:// when left out); Windows drive and network paths
  are recognised but, until the API accepts them, refused with a message
  saying so rather than failing on save; javascript: and data: are refused.

  Demo data lives in memory, so the test stays in-app after it changes anything.
*/

const linkForm = (page: Page) => page.getByRole('group', { name: 'Add a link or a note' });
const attachments = (page: Page) => page.locator('.attachment-list');

test.describe('attachment links', () => {
  test('a link without https:// is saved, listed and clickable as https://', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);

    await form.getByLabel('Link', { exact: true }).fill('example.com/brief-without-scheme');
    await form.getByRole('button', { name: 'Add link' }).click();
    const saved = attachments(page).getByRole('link', { name: 'https://example.com/brief-without-scheme', exact: true });
    await expect(saved).toHaveAttribute('href', 'https://example.com/brief-without-scheme');
    await expect(form.getByLabel('Link', { exact: true })).toHaveValue('');

    await form.getByLabel('Link', { exact: true }).fill('www.example.com/moodboard');
    await form.getByLabel(/^Label/).fill('Moodboard');
    await form.getByRole('button', { name: 'Add link' }).click();
    await expect(attachments(page).getByRole('link', { name: 'Moodboard', exact: true })).toHaveAttribute('href', 'https://www.example.com/moodboard');
  });

  test('a drive or network path is refused with the reason, and nothing is added', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    const before = await attachments(page).locator('.attachment-row').count();

    for (const path of ['Z:\\01 - New Server\\Kirby\\Moe\\Dec R', '\\\\server\\shared\\folder\\file.pdf']) {
      await form.getByLabel('Link', { exact: true }).fill(path);
      await form.getByRole('button', { name: 'Add link' }).click();
      await expect(form.getByText(/File paths cannot be saved yet/)).toBeVisible();
      await expect(form.getByLabel('Link', { exact: true })).toHaveValue(path);
    }
    await expect(attachments(page).locator('.attachment-row')).toHaveCount(before);
  });

  test('javascript: and data: links are refused', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    for (const value of ['javascript:alert(1)', 'data:text/html,<b>x</b>']) {
      await form.getByLabel('Link', { exact: true }).fill(value);
      await form.getByRole('button', { name: 'Add link' }).click();
      await expect(form.getByText('Only web addresses (http or https) and file paths can be added.')).toBeVisible();
    }
    await expect(attachments(page).locator('a[href^="javascript:"], a[href^="data:"]')).toHaveCount(0);
  });

  test('the create form takes a link without https:// as a pending attachment', async ({ page }) => {
    await open(page, '/tasks');
    await page.getByRole('button', { name: 'New task' }).click();
    const form = page.getByRole('dialog').getByRole('group', { name: 'Add a link or a note' });
    await form.getByLabel('Link', { exact: true }).fill('docs.example.com/brief');
    await form.getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByRole('dialog').getByText('https://docs.example.com/brief')).toBeVisible();
  });
});
