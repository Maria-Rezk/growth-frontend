import type { Page } from '@playwright/test';
import { expect, open, test } from './fixtures';

/*
  The Link field of task attachments: web addresses with or without a scheme
  are saved (sent as https:// when left out); javascript: and data: are
  refused. Windows drive and network paths:

  - where the API accepts them (backend 5b962b8+, VITE_ATTACHMENT_LINK_PATHS=true,
    the demo default here) they are saved exactly as typed, listed as plain
    text — never a link — and copied with Copy path;
  - elsewhere they are refused with a message saying so rather than failing
    on save. Run that variant with E2E_ATTACHMENT_LINK_PATHS=false.

  Demo data lives in memory, so the test stays in-app after it changes anything.
*/

const PATHS_ON = process.env.E2E_ATTACHMENT_LINK_PATHS !== 'false';

const linkForm = (page: Page) => page.getByRole('group', { name: 'Add a link or a note' });
const attachments = (page: Page) => page.locator('.attachment-list');
const linkField = (page: Page) => linkForm(page).getByLabel('Link', { exact: true });

test.describe('attachment links', () => {
  test('a link without https:// is saved, listed and clickable as https://', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);

    await linkField(page).fill('example.com/brief-without-scheme');
    await form.getByRole('button', { name: 'Add link' }).click();
    const saved = attachments(page).getByRole('link', { name: 'https://example.com/brief-without-scheme', exact: true });
    await expect(saved).toHaveAttribute('href', 'https://example.com/brief-without-scheme');
    await expect(linkField(page)).toHaveValue('');

    await linkField(page).fill('www.example.com/moodboard');
    await form.getByLabel(/^Label/).fill('Moodboard');
    await form.getByRole('button', { name: 'Add link' }).click();
    await expect(attachments(page).getByRole('link', { name: 'Moodboard', exact: true })).toHaveAttribute('href', 'https://www.example.com/moodboard');
  });

  test('javascript: and data: links are refused', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    for (const value of ['javascript:alert(1)', 'data:text/html,<b>x</b>']) {
      await linkField(page).fill(value);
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

test.describe('attachment paths — API accepts them (5b962b8)', () => {
  test.skip(!PATHS_ON, 'Paths are off for this run (E2E_ATTACHMENT_LINK_PATHS=false).');

  const PATHS = [
    { name: 'drive', path: 'Z:\\01 - New Server\\Kirby\\Moe\\Dec R', kind: 'File path' },
    { name: 'UNC', path: '\\\\server\\shared\\folder\\file.pdf', kind: 'Network path' },
    { name: 'Unicode', path: 'Z:\\عملاء\\تصميم\\شعار.png', kind: 'File path' },
    { name: 'Unicode UNC', path: '\\\\serveur\\partagé\\été 2026\\café.pdf', kind: 'Network path' },
  ];

  test('create → list → copy: each path is saved exactly, shown as text, never as a link', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    const before = await attachments(page).locator('.attachment-row').count();

    for (const [index, { path, kind }] of PATHS.entries()) {
      await linkField(page).fill(`  ${path}  `);
      await form.getByRole('button', { name: 'Add link' }).click();
      await expect(linkField(page)).toHaveValue('');

      const row = attachments(page).locator('.attachment-row--path').filter({ has: page.getByText(path, { exact: true }) });
      await expect(row).toHaveCount(1);
      await expect(row.getByText(path, { exact: true })).toHaveClass(/attachment-row__path/);
      await expect(row.getByText(new RegExp(`^${kind}`))).toBeVisible();
      // Never a link, never a scheme put in front of it.
      await expect(row.locator('a')).toHaveCount(0);
      await expect(attachments(page).locator('a[href^="file:" i], a[href^="z:" i], a[href^="\\\\"]')).toHaveCount(0);

      await row.getByRole('button', { name: `Copy path of ${path}` }).click();
      // The toasts of earlier copies may still be on screen.
      await expect(page.getByText('Path copied.').last()).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(path);
      await expect(attachments(page).locator('.attachment-row')).toHaveCount(before + index + 1);
    }
  });

  test('a malformed path is refused with the reason, and nothing is added', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    const before = await attachments(page).locator('.attachment-row').count();
    for (const value of ['Z:\\bad|name', 'Z:\\what?', '\\\\.\\pipe\\x', '\\\\server']) {
      await linkField(page).fill(value);
      await form.getByRole('button', { name: 'Add link' }).click();
      await expect(linkField(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(linkField(page)).toHaveValue(value);
    }
    await expect(attachments(page).locator('.attachment-row')).toHaveCount(before);
  });

  test('the create form keeps a path as a pending attachment, exactly as typed', async ({ page }) => {
    await open(page, '/tasks');
    await page.getByRole('button', { name: 'New task' }).click();
    const dialog = page.getByRole('dialog');
    const form = dialog.getByRole('group', { name: 'Add a link or a note' });
    await form.getByLabel('Link', { exact: true }).fill('\\\\server\\shared\\Brief.pdf');
    await form.getByRole('button', { name: 'Add link' }).click();
    await expect(dialog.getByText('\\\\server\\shared\\Brief.pdf', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: /server/ })).toHaveCount(0);
  });
});

test.describe('attachment paths — API older than 5b962b8', () => {
  test.skip(PATHS_ON, 'Paths are on for this run; run with E2E_ATTACHMENT_LINK_PATHS=false.');

  test('a drive or network path is refused with the reason, and nothing is added', async ({ page }) => {
    await open(page, '/tasks/task-1');
    const form = linkForm(page);
    const before = await attachments(page).locator('.attachment-row').count();

    for (const path of ['Z:\\01 - New Server\\Kirby\\Moe\\Dec R', '\\\\server\\shared\\folder\\file.pdf']) {
      await linkField(page).fill(path);
      await form.getByRole('button', { name: 'Add link' }).click();
      await expect(form.getByText(/File paths cannot be saved yet/)).toBeVisible();
      await expect(linkField(page)).toHaveValue(path);
    }
    await expect(attachments(page).locator('.attachment-row')).toHaveCount(before);
  });
});
