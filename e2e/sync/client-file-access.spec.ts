import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';

/*
  Client file access (backend 144564a) and post comments by role, against the
  real build (demo mode off) with the API stubbed here. Demo mode never sends
  a request, so it cannot show what a 404 from the API does on screen.

  The API's rule, as the stub plays it: a Client Owner or Reviewer gets a file
  only when it is on a post shown to them; anything else is `404 File not
  found`. The frontend must say "File not available", ask once, and never try
  another way round.

    npx playwright test -c playwright.sync.config.ts e2e/sync/client-file-access.spec.ts
*/

const COMPANY = '00000000-0000-4000-8000-000000000001';
const POST = '20000000-0000-4000-8000-000000000001';
const SHARED_FILE = '30000000-0000-4000-8000-000000000001';
const INTERNAL_FILE = '30000000-0000-4000-8000-000000000002';
const iso = '2026-11-30T09:00:00.000Z';

interface Logged { method: string; path: string; status: number }

function attachment(id: string, fileId: string, name: string) {
  return {
    id, kind: 'FILE', entityType: 'POST', entityId: POST, label: null, url: null, text: null,
    fileId, file: { id: fileId, originalName: name, mimeType: 'application/pdf', size: 2048 },
    uploadedById: 'staff', uploadedBy: { id: 'staff', fullName: 'Agency Staff' }, createdAt: iso,
  };
}

/** A stand-in for the API for one person holding `roles` on one client. */
async function stubApi(context: BrowserContext, roles: string[]): Promise<Logged[]> {
  const log: Logged[] = [];
  const user = { id: 'u-viewer', email: 'viewer@example.test', fullName: 'Pat Viewer', platformRole: 'USER' };
  const company = { id: COMPANY, name: 'Acme Hotel', status: 'ACTIVE' };

  const json = async (route: Route, status: number, body: unknown, path: string) => {
    log.push({ method: route.request().method(), path, status });
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  };

  await context.route('**/signed-file/**', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'the shared file' }));
  await context.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    const method = request.method();

    if (method !== 'GET') {
      if (path === '/auth/refresh') return json(route, 200, { accessToken: 'stub-token', user }, path);
      return json(route, 200, {}, path);
    }
    if (path === '/auth/me') return json(route, 200, { user }, path);
    if (path === '/me/memberships') return json(route, 200, [{ id: 'm1', companyId: COMPANY, roles, role: roles[0], status: 'ACTIVE', company }], path);
    if (path === '/companies') return json(route, 200, [company], path);
    if (path === '/notifications/unread-count') return json(route, 200, { count: 0 }, path);
    if (path === '/me/notification-preferences') return json(route, 200, { mutedTypes: [], emailDigest: true }, path);
    if (path === `/companies/${COMPANY}/posts/${POST}`) {
      return json(route, 200, { id: POST, companyId: COMPANY, title: 'December launch reel', caption: 'Ready for you.', status: 'READY_FOR_CLIENT', createdAt: iso, updatedAt: iso }, path);
    }
    if (path === `/companies/${COMPANY}/posts/${POST}/attachments`) {
      return json(route, 200, [attachment('a-shared', SHARED_FILE, 'Shared brief.pdf'), attachment('a-internal', INTERNAL_FILE, 'Internal costing.pdf')], path);
    }
    if (path === `/companies/${COMPANY}/files/${SHARED_FILE}/download-url`) {
      return json(route, 200, { url: `${new URL(request.url()).origin}/signed-file/shared.pdf` }, path);
    }
    if (path === `/companies/${COMPANY}/files/${INTERNAL_FILE}/download-url`) {
      return json(route, 404, { statusCode: 404, message: 'File not found', error: 'Not Found' }, path);
    }
    return json(route, 200, [], path);
  });
  return log;
}

async function openPost(page: Page) {
  await page.goto(`/posts/${POST}`);
  await expect(page.getByRole('heading', { name: 'December launch reel' }).first()).toBeVisible();
}

const attachmentsCard = (page: Page) => page.locator('.attachment-list');
const fileRequests = (log: Logged[]) => log.filter((entry) => entry.path.includes('/files/'));

test.describe('client file access', () => {
  for (const role of ['CLIENT_REVIEWER', 'CLIENT_OWNER']) {
    test(`${role}: a file on the post opens; a file the API withholds says "File not available", once`, async ({ page, context }) => {
      const log = await stubApi(context, [role]);
      await openPost(page);

      // The shared file opens in a new tab at the signed URL.
      const [tab] = await Promise.all([
        context.waitForEvent('page'),
        attachmentsCard(page).getByRole('button', { name: 'Open Shared brief.pdf' }).click(),
      ]);
      await expect.poll(() => tab.url()).toContain('/signed-file/shared.pdf');
      await tab.close();

      // The withheld one: the message, no tab left open, and no second try.
      const pagesBefore = context.pages().length;
      await attachmentsCard(page).getByRole('button', { name: 'Open Internal costing.pdf' }).click();
      await expect(page.getByText('File not available.')).toBeVisible();
      await expect.poll(() => context.pages().length).toBe(pagesBefore);
      await page.waitForTimeout(500);
      const internal = fileRequests(log).filter((entry) => entry.path.includes(INTERNAL_FILE));
      expect(internal).toEqual([{ method: 'GET', path: `/companies/${COMPANY}/files/${INTERNAL_FILE}/download-url`, status: 404 }]);

      // Nothing outside the post was asked for: no task, lead, campaign or brand-profile files.
      expect(log.filter((entry) => /\/(tasks|leads|campaigns|brand-profile)\//.test(entry.path) && entry.path.includes('attachments'))).toEqual([]);
    });
  }
});

test.describe('post comments by role (backend 144564a)', () => {
  test('a Software Developer reads the comments but is not offered a box the API would refuse', async ({ page, context }) => {
    await stubApi(context, ['SOFTWARE_DEVELOPER']);
    await openPost(page);
    await expect(page.getByText('Your role can read the comments on a post but not add to them.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveCount(0);
    // Nor post assets: a Software Developer adds no files to posts.
    await expect(page.getByText('Design, video and reference files for this post, each tagged by type.')).toHaveCount(0);
  });

  for (const role of ['SUPPORTER', 'MARKETING_MANAGER', 'VIDEO_EDITOR']) {
    test(`a ${role} can comment`, async ({ page, context }) => {
      await stubApi(context, [role]);
      await openPost(page);
      await expect(page.getByRole('textbox', { name: 'Comment' })).toBeVisible();
      await expect(page.getByText('Internal note (hidden from client)')).toBeVisible();
    });
  }
});
