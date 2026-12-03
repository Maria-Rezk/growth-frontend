import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';

/*
  Backend readiness: how the frontend behaves against the API as it is today
  AND as the backend handoff says it will be (docs/backend-handoff-product-audit.md,
  BE-01…BE-14). Real build, demo mode off, API stubbed here.

  These are NOT contract tests and prove nothing about the real backend: the
  stub plays the responses the handoff specifies (status codes, bodies), so
  that when the backend ships, the frontend is already known to cope — no
  error loops, no data shown that should not be, the server's own message on
  screen. Real compatibility is established only on staging (release doc §5).

    npx playwright test -c playwright.sync.config.ts e2e/sync/backend-readiness.spec.ts
*/

const COMPANY = '00000000-0000-4000-8000-000000000001';
const POST = '20000000-0000-4000-8000-000000000001';
const TASK = '10000000-0000-4000-8000-000000000001';
const LEAD = '40000000-0000-4000-8000-000000000001';
const iso = '2026-11-30T09:00:00.000Z';

const VIEWER = { id: 'u-viewer', email: 'viewer@example.test', fullName: 'Pat Viewer', platformRole: 'USER' };
const OTHER = { id: 'u-other', email: 'other@example.test', fullName: 'Sam Other', platformRole: 'USER' };

interface Logged { method: string; path: string; status: number; body: unknown }
type Reply = [number, unknown];
type Override = (method: string, path: string, body: unknown) => Reply | undefined;

/** One person holding `roles` on one client. `override` answers first; everything else gets a harmless default. */
async function stubApi(context: BrowserContext, roles: string[], override: Override = () => undefined): Promise<Logged[]> {
  const log: Logged[] = [];
  const company = { id: COMPANY, name: 'Acme Hotel', status: 'ACTIVE' };
  await context.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    const method = request.method();
    let body: unknown = null;
    try { body = request.postDataJSON(); } catch { body = request.postData(); }
    const reply = (status: number, payload: unknown) => {
      log.push({ method, path, status, body });
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    };
    const custom = override(method, path, body);
    if (custom) return reply(custom[0], custom[1]);
    if (path === '/auth/refresh') return reply(200, { accessToken: 'stub-token', user: VIEWER });
    if (method !== 'GET') return reply(200, {});
    if (path === '/auth/me') return reply(200, { user: VIEWER });
    if (path === '/me/memberships') return reply(200, [{ id: 'm-viewer', companyId: COMPANY, userId: VIEWER.id, roles, role: roles[0], status: 'ACTIVE', company }]);
    if (path === '/companies') return reply(200, [company]);
    if (path === '/notifications/unread-count') return reply(200, { count: 0 });
    if (path === '/me/notification-preferences') return reply(200, { mutedTypes: [], emailDigest: true });
    if (path === `/companies/${COMPANY}/posts/${POST}`) {
      return reply(200, { id: POST, companyId: COMPANY, title: 'December launch reel', caption: 'Ready for you.', status: 'READY_FOR_CLIENT', contentType: 'REEL', platform: 'INSTAGRAM', createdAt: iso, updatedAt: iso });
    }
    if (path === `/companies/${COMPANY}/posts`) {
      return reply(200, [{ id: POST, companyId: COMPANY, title: 'December launch reel', status: 'READY_FOR_CLIENT', contentType: 'REEL', platform: 'INSTAGRAM', createdAt: iso, updatedAt: iso }]);
    }
    return reply(200, []);
  });
  return log;
}

const comment = (id: string, text: string, isInternal: boolean) => ({
  id, postId: POST, companyId: COMPANY, userId: 'staff', comment: text, isInternal, createdAt: iso, user: { id: 'staff', fullName: 'Agency Staff' },
});

const INTERNAL_TEXT = 'INTERNAL: margin on this one is thin';
const PUBLIC_TEXT = 'Here is the reel for your approval.';

async function openPost(page: Page) {
  await page.goto(`/posts/${POST}`);
  await expect(page.getByRole('heading', { name: 'December launch reel' }).first()).toBeVisible();
}

// ---------------------------------------------------------------- BE-01 / BE-12

test.describe('BE-01 internal post comments, client side', () => {
  for (const role of ['CLIENT_OWNER', 'CLIENT_REVIEWER']) {
    test(`${role}, today's API (internal comment in the response): it is not shown`, async ({ page, context }) => {
      await stubApi(context, [role], (method, path) =>
        method === 'GET' && path.endsWith(`/posts/${POST}/comments`) ? [200, [comment('c1', INTERNAL_TEXT, true), comment('c2', PUBLIC_TEXT, false)]] : undefined);
      await openPost(page);
      await expect(page.getByText(PUBLIC_TEXT)).toBeVisible();
      await expect(page.getByText(INTERNAL_TEXT)).toHaveCount(0);
    });

    test(`${role}, after BE-01 (API filters): the thread renders unchanged`, async ({ page, context }) => {
      await stubApi(context, [role], (method, path) =>
        method === 'GET' && path.endsWith(`/posts/${POST}/comments`) ? [200, [comment('c2', PUBLIC_TEXT, false)]] : undefined);
      await openPost(page);
      await expect(page.getByText(PUBLIC_TEXT)).toBeVisible();
      await expect(page.getByText('Internal note (hidden from client)')).toHaveCount(0);
    });
  }

  test('BE-12: a client comment is always sent as not internal', async ({ page, context }) => {
    const log = await stubApi(context, ['CLIENT_OWNER'], (method, path, body) =>
      method === 'POST' && path.endsWith(`/posts/${POST}/comments`) ? [201, { ...comment('c3', String((body as { comment?: string }).comment), false) }] : undefined);
    await openPost(page);
    await page.getByRole('textbox', { name: 'Comment' }).fill('Looks great, one change please.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => log.filter((entry) => entry.method === 'POST' && entry.path.endsWith('/comments')).length).toBe(1);
    const sent = log.find((entry) => entry.method === 'POST' && entry.path.endsWith('/comments'))!.body as { isInternal?: boolean };
    expect(sent.isInternal).toBe(false);
  });
});

// ---------------------------------------------------------------- BE-03

test.describe('BE-03 client read scope: the portal never asks for agency data', () => {
  const AGENCY_DATA = /\/companies\/[^/]+\/(tasks|leads|campaigns|responsibility-)/;

  for (const role of ['CLIENT_OWNER', 'CLIENT_REVIEWER']) {
    test(`${role}: every portal page, and every agency address typed by hand, sends no request for tasks, leads, campaigns or the matrix`, async ({ page, context }) => {
      // Play the post-BE-03 API: those routes refuse client accounts.
      const log = await stubApi(context, [role], (method, path) =>
        AGENCY_DATA.test(path) ? [403, { statusCode: 403, message: 'Forbidden resource', error: 'Forbidden' }] : undefined);
      for (const path of ['/home', '/posts', `/posts/${POST}`, '/content-plans', '/brand-profile', '/reports', '/notifications']) {
        await page.goto(path);
        await expect(page.locator('main h1').first()).toBeVisible();
      }
      for (const path of ['/tasks', '/leads', '/campaigns', '/responsibilities', '/my-work', '/approvals']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/home$/);
      }
      await page.waitForTimeout(500);
      expect(log.filter((entry) => AGENCY_DATA.test(entry.path)).map((entry) => `${entry.method} ${entry.path}`)).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------- BE-04

const task = {
  id: TASK, companyId: COMPANY, title: 'Hero banner', description: 'Design the hero banner.', status: 'IN_PROGRESS', priority: 'MEDIUM',
  taskTypes: ['DESIGN'], customTaskType: null, isDraft: false, assignedToId: VIEWER.id, assignedTo: VIEWER,
  approverId: OTHER.id, approver: { ...OTHER, status: 'ACTIVE' }, assignees: [], createdById: OTHER.id, createdBy: OTHER,
  startedAt: iso, submittedForReviewAt: null, reviewedAt: null, reviewNote: null, dueDate: '2026-12-10T09:00:00.000Z', createdAt: iso, updatedAt: iso,
};

test('PO-02: on a task with an approver, a Designer who did not create it is offered neither Done nor Canceled', async ({ page, context }) => {
  const log = await stubApi(context, ['DESIGNER'], (method, path) =>
    method === 'GET' && path === `/companies/${COMPANY}/tasks/${TASK}` ? [200, task] : undefined);
  await page.goto(`/tasks/${TASK}`);
  await expect(page.getByRole('heading', { name: 'Hero banner' }).first()).toBeVisible();
  const options = page.getByLabel('Status').locator('option');
  await expect(options).toHaveText(['Todo', 'In Progress', 'Blocked']);
  expect(log.filter((entry) => entry.method === 'PATCH')).toEqual([]);
});

test('PO-02: the task creator may cancel; an Account Manager may cancel anything', async ({ page, context }) => {
  await stubApi(context, ['DESIGNER'], (method, path) =>
    method === 'GET' && path === `/companies/${COMPANY}/tasks/${TASK}` ? [200, { ...task, createdById: VIEWER.id, createdBy: VIEWER }] : undefined);
  await page.goto(`/tasks/${TASK}`);
  await expect(page.getByLabel('Status').locator('option', { hasText: 'Canceled' })).toHaveCount(1);
  await expect(page.getByLabel('Status').locator('option', { hasText: 'Done' })).toHaveCount(0);
});

test('BE-04: a status the API refuses (409) leaves the task as it was and says why', async ({ page, context }) => {
  const message = 'This task has an approver: it is closed by approving it, not from the status menu.';
  await stubApi(context, ['ACCOUNT_MANAGER'], (method, path) => {
    if (method === 'GET' && path === `/companies/${COMPANY}/tasks/${TASK}`) return [200, task];
    if (method === 'PATCH' && path === `/companies/${COMPANY}/tasks/${TASK}/status`) {
      return [409, { statusCode: 409, error: 'Conflict', code: 'REVIEW_ACTIONS_ONLY', message }];
    }
    return undefined;
  });
  await page.goto(`/tasks/${TASK}`);
  await expect(page.getByRole('heading', { name: 'Hero banner' }).first()).toBeVisible();
  await page.getByLabel('Status').selectOption('BLOCKED');
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByLabel('Status')).toHaveValue('IN_PROGRESS');
});

// ---------------------------------------------------------------- BE-05

test('BE-05: a removal the API refuses (409 LAST_ACCOUNT_MANAGER) keeps the member and shows the reason', async ({ page, context }) => {
  const message = 'Acme Hotel needs at least one active Account Manager. Add another before removing this one.';
  const members = [
    { id: 'm-viewer', companyId: COMPANY, userId: VIEWER.id, roles: ['ACCOUNT_MANAGER'], role: 'ACCOUNT_MANAGER', status: 'ACTIVE', user: VIEWER },
    { id: 'm-other', companyId: COMPANY, userId: OTHER.id, roles: ['ACCOUNT_MANAGER'], role: 'ACCOUNT_MANAGER', status: 'ACTIVE', user: OTHER },
  ];
  const log = await stubApi(context, ['ACCOUNT_MANAGER'], (method, path) => {
    if (method === 'GET' && path === `/companies/${COMPANY}/members`) return [200, members];
    if (method === 'DELETE' && path === `/companies/${COMPANY}/members/m-other`) {
      return [409, { statusCode: 409, error: 'Conflict', code: 'LAST_ACCOUNT_MANAGER', message }];
    }
    return undefined;
  });
  await page.goto('/members');
  const row = page.getByRole('row', { name: /Sam Other/ });
  await row.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByText('Sam Other removed from this client.')).toHaveCount(0);
  await expect(row).toBeVisible();
  expect(log.filter((entry) => entry.method === 'DELETE')).toHaveLength(1);
});

// ---------------------------------------------------------------- BE-08

test('PO-11 (on) and BE-08: a Designer is not offered as a lead assignee; a refusal (400) for someone offered keeps the owner and shows the reason', async ({ page, context }) => {
  const message = 'Sia Sales cannot take more leads on this client.';
  const SALES = { id: 'u-sales', email: 'sia@example.test', fullName: 'Sia Sales', platformRole: 'USER' };
  const lead = {
    id: LEAD, companyId: COMPANY, name: 'Nour Clinic', email: 'hello@nour.example', phone: '+963 999 111 222', source: 'INSTAGRAM',
    status: 'CONTACTED', assignedToId: VIEWER.id, assignedTo: VIEWER, nextFollowUpAt: '2026-12-05T09:00:00.000Z', createdAt: iso, updatedAt: iso,
  };
  const members = [
    { id: 'm-viewer', companyId: COMPANY, userId: VIEWER.id, roles: ['ACCOUNT_MANAGER'], role: 'ACCOUNT_MANAGER', status: 'ACTIVE', user: VIEWER },
    { id: 'm-other', companyId: COMPANY, userId: OTHER.id, roles: ['DESIGNER'], role: 'DESIGNER', status: 'ACTIVE', user: OTHER },
    { id: 'm-sales', companyId: COMPANY, userId: SALES.id, roles: ['SALES_AGENT'], role: 'SALES_AGENT', status: 'ACTIVE', user: SALES },
  ];
  const log = await stubApi(context, ['ACCOUNT_MANAGER'], (method, path) => {
    if (method === 'GET' && path === `/companies/${COMPANY}/leads/${LEAD}`) return [200, lead];
    if (method === 'GET' && path === `/companies/${COMPANY}/members`) return [200, members];
    if (method === 'PATCH' && path === `/companies/${COMPANY}/leads/${LEAD}`) {
      return [400, { statusCode: 400, error: 'Bad Request', code: 'ASSIGNEE_CANNOT_WORK_LEADS', message }];
    }
    return undefined;
  });
  await page.goto(`/leads/${LEAD}`);
  await expect(page.getByRole('heading', { name: 'Nour Clinic' }).first()).toBeVisible();
  const picker = page.getByLabel('Assigned to');
  // PO-11 approved: only roles that can work leads are offered.
  await expect(picker.locator('option', { hasText: 'Sia Sales' })).toHaveCount(1);
  await expect(picker.locator('option', { hasText: 'Sam Other' })).toHaveCount(0);
  await picker.selectOption({ label: 'Sia Sales' });
  await expect(page.getByText(message)).toBeVisible();
  await expect(picker).toHaveValue(/^u-viewer::/);
  expect(log.filter((entry) => entry.method === 'PATCH')).toHaveLength(1);
});
