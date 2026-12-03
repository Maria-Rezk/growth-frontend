import { expect, test, type BrowserContext, type Route } from '@playwright/test';

/*
  PO-01 phase 1: one login, two kinds of workspace. Pat is
  Account Manager on Atlas (agency) and Client Reviewer on Nova (client
  portal). Real build, demo mode off, API stubbed here — this proves what the
  frontend asks for and shows, not what the real API returns (that needs
  staging).

    npx playwright test -c playwright.sync.config.ts e2e/sync/workspaces.spec.ts
*/

const ATLAS = '00000000-0000-4000-8000-00000000000a';
const NOVA = '00000000-0000-4000-8000-00000000000b';
const TASK = '10000000-0000-4000-8000-00000000000a';
const REFUSED_TASK = '10000000-0000-4000-8000-00000000000b';
const PLAN = '30000000-0000-4000-8000-000000000003';
const iso = '2026-12-01T09:00:00.000Z';
const PAT = { id: 'u-pat', email: 'pat@example.test', fullName: 'Pat Mixed', platformRole: 'USER' };
const ACTIVE_COMPANY_KEY = 'growth.activeCompanyId';

/** Anything a client portal must never ask for (PO-01). */
const AGENCY_DATA = /\/companies\/[^/]+\/(tasks|leads|campaigns|responsibility-|members|automations)/;

interface Logged { method: string; path: string }

async function stubApi(context: BrowserContext): Promise<Logged[]> {
  const log: Logged[] = [];
  const atlas = { id: ATLAS, name: 'Atlas', status: 'ACTIVE' };
  const nova = { id: NOVA, name: 'Nova', status: 'ACTIVE' };
  await context.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    const method = request.method();
    log.push({ method, path });
    const reply = (status: number, payload: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    if (path === '/auth/refresh') return reply(200, { accessToken: 'stub-token', user: PAT });
    if (method !== 'GET') return reply(200, {});
    if (path === '/auth/me') return reply(200, { user: PAT });
    if (path === '/me/memberships') {
      return reply(200, [
        { id: 'm-a', companyId: ATLAS, userId: PAT.id, roles: ['ACCOUNT_MANAGER'], role: 'ACCOUNT_MANAGER', status: 'ACTIVE', company: atlas },
        { id: 'm-b', companyId: NOVA, userId: PAT.id, roles: ['CLIENT_REVIEWER'], role: 'CLIENT_REVIEWER', status: 'ACTIVE', company: nova },
      ]);
    }
    if (path === '/companies') return reply(200, [atlas, nova]);
    if (path === '/notifications/unread-count') return reply(200, { count: 0 });
    if (path === '/me/notification-preferences') return reply(200, { mutedTypes: [], emailDigest: true });
    if (path === `/companies/${ATLAS}/tasks/${TASK}`) {
      return reply(200, { id: TASK, companyId: ATLAS, title: 'Atlas internal brief', status: 'TODO', priority: 'MEDIUM', taskTypes: ['DESIGN'], isDraft: false, assignees: [], approverId: null, createdAt: iso, updatedAt: iso });
    }
    if (path === `/companies/${ATLAS}/tasks/${REFUSED_TASK}`) {
      // A refusal whose wording names the record: none of it may reach the screen.
      return reply(403, { statusCode: 403, message: 'Task "Nova pricing review" is restricted to Nova account staff', error: 'Forbidden' });
    }
    if (path === `/companies/${NOVA}/content-plans` || path === `/companies/${ATLAS}/content-plans`) {
      const companyId = path.includes(NOVA) ? NOVA : ATLAS;
      return reply(200, [{ id: PLAN, companyId, title: 'January plan', status: 'CLIENT_REVIEW', createdAt: iso }]);
    }
    return reply(200, []);
  });
  return log;
}

/** The first page load starts in `companyId`; later loads (Back across documents) keep whatever the app chose since. */
const startIn = (context: BrowserContext, companyId: string) =>
  context.addInitScript(([key, id]) => { if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, id); }, [ACTIVE_COMPANY_KEY, companyId]);

test('My work asks for tasks on the agency client only, never on the client portal', async ({ page, context }) => {
  const log = await stubApi(context);
  await startIn(context, ATLAS);
  await page.goto('/my-work');
  await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible();
  await expect.poll(() => log.some((entry) => entry.path === `/companies/${ATLAS}/tasks/my`)).toBe(true);
  await page.waitForTimeout(300);
  expect(log.filter((entry) => entry.path.startsWith(`/companies/${NOVA}/tasks`))).toEqual([]);
});

test('switching from an Atlas task to Nova lands on the client Home, and Back does not return to the task', async ({ page, context }) => {
  const log = await stubApi(context);
  await startIn(context, ATLAS);
  await page.goto('/my-work');
  await page.goto(`/tasks/${TASK}`);
  await expect(page.getByRole('heading', { name: 'Atlas internal brief' }).first()).toBeVisible();

  const switcher = page.getByRole('combobox', { name: 'Client' });
  // Chrome does not expose <optgroup> as a role inside a closed select: read the markup.
  await expect(switcher.locator('optgroup[label="Client portal"] option')).toHaveText(['Nova']);
  const before = log.length;
  await switcher.selectOption(NOVA);
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText('Client portal', { exact: true })).toBeVisible();
  await expect(page.getByText('Atlas internal brief')).toHaveCount(0);

  await page.goBack();
  await expect(page).not.toHaveURL(new RegExp(`/tasks/${TASK}$`));
  await page.waitForTimeout(300);
  expect(log.slice(before).filter((entry) => AGENCY_DATA.test(entry.path)).map((entry) => `${entry.method} ${entry.path}`)).toEqual([]);
});

test('a task the API refuses (403) reads as not found, without the server wording or any cached copy', async ({ page, context }) => {
  await stubApi(context);
  await startIn(context, ATLAS);
  await page.goto(`/tasks/${REFUSED_TASK}`);
  await expect(page.getByRole('heading', { name: 'Task not found' })).toBeVisible();
  await expect(page.getByText(/not shared with you/)).toBeVisible();
  await expect(page.getByText(/Nova pricing review|restricted to/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to tasks' })).toBeVisible();
});

test('PO-04: plan move controls are for agency plan editors; the Nova portal gets none, and moves nothing', async ({ page, context }) => {
  const log = await stubApi(context);
  await startIn(context, ATLAS);
  await page.goto(`/content-plans/${PLAN}`);
  const moves = page.getByRole('group', { name: 'Move this plan' }).getByRole('button');
  // Account Manager on Atlas: the moves the lifecycle allows from Client review.
  await expect(moves).toHaveText(['Record client approval', 'Back to internal review', 'Archive']);

  await page.getByRole('combobox', { name: 'Client' }).selectOption(NOVA);
  await expect(page).toHaveURL(/\/home$/);
  await page.goto(`/content-plans/${PLAN}`);
  await expect(page.getByRole('heading', { name: 'Plan status' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Move this plan' })).toHaveCount(0);
  expect(log.filter((entry) => entry.method !== 'GET' && entry.path.includes('/content-plans'))).toEqual([]);
});
