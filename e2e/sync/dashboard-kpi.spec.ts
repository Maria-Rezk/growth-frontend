import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ACME, BETA, DashboardStub, GAMMA, NOW, OMAR, RANA, TODAY, overview } from './dashboardStub';

/*
  Operations dashboard: KPI tiles, the filter bar, and the lists behind each
  number. Real build (demo mode off) against a fixed agency (dashboardStub.ts)
  whose every count is known:

                          today   today   Acme    Acme    Acme    Acme     Beta   Gamma
                          all     Acme    +Rana   +Omar   7 days  30 days  today  (archived)
    Active clients          2       1       1       1       1       1        1      0
    Active employees        4       4       1       1       4       4        4      4
    Due today / in period   3       2       1       1       5       6        1      0
    Overdue                 6       5       2       2       5       5        1      0
    Blocked tasks           3       2       1       1       2       2        1      0
    Waiting on clients      3       2       1       1       2       2        1      0
    Follow-ups              2       2       1       1       2       3        0      0
    Overdue follow-ups      3       2       2       0       2       2        1      0
    Published               1       1       1       1       2       2        0      0

  The clock is fixed at 12:00 on Thursday 12 Nov 2026 in Amman (09:00 UTC).

    npx playwright test -c playwright.sync.config.ts e2e/sync/dashboard-kpi.spec.ts
*/

type Figures = ReturnType<typeof overview>;
type Key = Exclude<keyof Figures, 'range'>;
const KEYS: Key[] = ['activeClients', 'activeEmployees', 'dueToday', 'overdue', 'blockedTasks', 'waitingClientApproval', 'leadFollowUpsToday', 'overdueLeadFollowUps', 'publishedToday'];

const TABLE: Array<{ name: string; query: string; values: number[] }> = [
  { name: 'today, all', query: '', values: [2, 4, 3, 6, 3, 3, 2, 3, 1] },
  { name: 'today, Acme', query: `clientId=${ACME}`, values: [1, 4, 2, 5, 2, 2, 2, 2, 1] },
  { name: 'Acme + Rana', query: `clientId=${ACME}&employeeId=${RANA}`, values: [1, 1, 1, 2, 1, 1, 1, 2, 1] },
  { name: 'Acme + Omar', query: `clientId=${ACME}&employeeId=${OMAR}`, values: [1, 1, 1, 2, 1, 1, 1, 0, 1] },
  { name: 'Acme, last 7 days', query: `from=2026-11-06&to=${TODAY}&clientId=${ACME}`, values: [1, 4, 5, 5, 2, 2, 2, 2, 2] },
  { name: 'Acme, last 30 days', query: `from=2026-10-14&to=${TODAY}&clientId=${ACME}`, values: [1, 4, 6, 5, 2, 2, 3, 2, 2] },
  { name: 'Beta, today', query: `clientId=${BETA}`, values: [1, 4, 1, 1, 1, 1, 0, 1, 0] },
  { name: 'Gamma (archived)', query: `clientId=${GAMMA}`, values: [0, 4, 0, 0, 0, 0, 0, 0, 0] },
];

async function boot(page: Page, api: DashboardStub, path: string) {
  await page.clock.setFixedTime(NOW);
  await api.attach(page);
  await page.goto(path);
}

/*
  Wait until the page's web font has finished loading. Inter comes from Google
  Fonts with `display=swap`: text first lays out in the fallback font and
  reflows when Inter arrives, which changes how the tile hints wrap and so the
  grid's height by up to ~34 px. A layout measurement taken across that swap
  compares two fonts, not two loading states (QA-01). Offline, the load fails
  and the fallback stays: that is settled too.
*/
async function fontsSettled(page: Page) {
  await page.evaluate(async () => {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
    await Promise.all(links.map((link) => (link.sheet ? null : new Promise((resolve) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', resolve, { once: true });
    }))));
    await Promise.all(['400', '500', '600'].map((weight) => document.fonts.load(`${weight} 1em Inter`).catch(() => null)));
    await document.fonts.ready;
  });
}

const tile = (page: Page, key: Key) => page.locator(`[data-kpi="${key}"]`);
const tileValue = (page: Page, key: Key) => tile(page, key).locator('.kpi-tile__value');

async function expectFigures(page: Page, values: number[]) {
  for (const [index, key] of KEYS.entries()) {
    await expect(tileValue(page, key), key).toHaveText(String(values[index]));
  }
}

/** Distinct records a list page links to — board, pipeline or table alike. */
async function listed(page: Page, kind: 'tasks' | 'leads' | 'posts'): Promise<number> {
  return page.locator(`main a[href^="/${kind}/"]`).evaluateAll((links, prefix) => {
    const ids = new Set(links.map((link) => link.getAttribute('href')).filter((href) => href && new RegExp(`^/${prefix}/[0-9a-f-]{36}$`).test(href)));
    return ids.size;
  }, kind);
}

/** A filter-bar control by its exact label. */
const field = (page: Page, label: 'From' | 'To' | 'Client' | 'Employee') =>
  page.getByRole('search', { name: 'Dashboard filters' }).getByLabel(label, { exact: true });

const tableRows = (page: Page) => page.locator('main table.data-table tbody tr');

const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
const pathAndQuery = (page: Page) => { const url = new URL(page.url()); return `${url.pathname}${url.search}`; };

test.describe('operations dashboard KPIs', () => {
  test('every tile shows the fixture count, for every filter combination, and asks the API with the right ids', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, '/admin/dashboard');
    for (const row of TABLE) {
      await page.goto(`/admin/dashboard${row.query ? `?${row.query}` : ''}`);
      await test.step(row.name, async () => {
        await expectFigures(page, row.values);
        const sent = api.overviewRequests().at(-1)!.query;
        const expected = new URLSearchParams(row.query);
        expect(sent.from).toBe(expected.get('from') ?? TODAY);
        expect(sent.to).toBe(expected.get('to') ?? TODAY);
        expect(sent.clientId).toBe(expected.get('clientId') ?? undefined);
        expect(sent.employeeId).toBe(expected.get('employeeId') ?? undefined);
      });
    }
  });

  for (const combo of [
    { name: 'Acme', query: `clientId=${ACME}` },
    { name: 'Acme + Rana', query: `clientId=${ACME}&employeeId=${RANA}` },
    { name: 'Acme + Omar', query: `clientId=${ACME}&employeeId=${OMAR}` },
    { name: 'Acme, last 30 days', query: `from=2026-10-14&to=${TODAY}&clientId=${ACME}` },
  ]) {
    test(`each exact tile opens a list with the same count — ${combo.name}`, async ({ page }) => {
      const api = new DashboardStub();
      const dashboard = `/admin/dashboard?${combo.query}`;
      await boot(page, api, dashboard);
      await expect(tileValue(page, 'overdue')).not.toHaveText('—');

      const cases: Array<{ key: Key; kind: 'tasks' | 'leads' | 'posts'; path: string }> = [
        { key: 'dueToday', kind: 'tasks', path: '/tasks' },
        { key: 'overdue', kind: 'tasks', path: '/tasks' },
        { key: 'blockedTasks', kind: 'tasks', path: '/tasks' },
        { key: 'waitingClientApproval', kind: 'posts', path: '/posts' },
        { key: 'leadFollowUpsToday', kind: 'leads', path: '/leads' },
        { key: 'overdueLeadFollowUps', kind: 'leads', path: '/leads' },
      ];
      for (const item of cases) {
        await test.step(item.key, async () => {
          const expected = Number(await tileValue(page, item.key).textContent());
          await tile(page, item.key).click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(item.path);
          // The client switch happened and its parameter is gone.
          await expect.poll(() => query(page).client).toBeUndefined();
          expect(query(page).kpi).toBe(item.key);
          await expect(page.getByTestId('kpi-origin')).toBeVisible();
          if (expected === 0) {
            await expect(page.getByText(/match these filters/i).first()).toBeVisible();
          } else {
            await expect.poll(() => listed(page, item.kind), { timeout: 15_000 }).toBe(expected);
          }
          // The workspace is the dashboard's client.
          await expect(page.getByTestId('kpi-origin')).not.toContainText('covers every client');
          await page.goBack();
          await expect.poll(() => pathAndQuery(page)).toBe(dashboard);
          await expect(tileValue(page, item.key)).toHaveText(String(expected));
        });
      }

      await test.step('activeClients', async () => {
        await tile(page, 'activeClients').click();
        await expect(page).toHaveURL(/\/admin\/clients\?status=ACTIVE&client=/);
        await expect(tableRows(page)).toHaveCount(1);
        await expect(page.getByLabel('Status')).toHaveValue('ACTIVE');
        await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Client: Acme');
        await page.goBack();
      });
    });
  }

  test('carries only the filters that shaped each number', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?from=2026-11-06&to=${TODAY}&clientId=${ACME}&employeeId=${RANA}`);
    const href = async (key: Key) => new URL((await tile(page, key).getAttribute('href'))!, 'http://x').searchParams;
    await expect(tileValue(page, 'overdue')).toHaveText('2');

    expect(Object.fromEntries(await href('activeClients'))).toEqual({ status: 'ACTIVE', client: ACME, kpi: 'activeClients' });
    expect(Object.fromEntries(await href('activeEmployees'))).toEqual({ status: 'ACTIVE', employee: RANA, kpi: 'activeEmployees' });
    expect(Object.fromEntries(await href('dueToday'))).toEqual({ due: 'period', dueFrom: '2026-11-06', dueTo: TODAY, lead: RANA, kpi: 'dueToday', client: ACME });
    expect(Object.fromEntries(await href('overdue'))).toEqual({ due: 'overdue', lead: RANA, kpi: 'overdue', client: ACME });
    expect(Object.fromEntries(await href('blockedTasks'))).toEqual({ status: 'BLOCKED', lead: RANA, kpi: 'blockedTasks', client: ACME });
    expect(Object.fromEntries(await href('waitingClientApproval'))).toEqual({ status: 'READY_FOR_CLIENT', createdBy: RANA, kpi: 'waitingClientApproval', client: ACME });
    expect(Object.fromEntries(await href('leadFollowUpsToday'))).toEqual({ due: 'period', dueFrom: '2026-11-06', dueTo: TODAY, assignee: RANA, kpi: 'leadFollowUpsToday', client: ACME });
    expect(Object.fromEntries(await href('overdueLeadFollowUps'))).toEqual({ due: 'overdue', assignee: RANA, kpi: 'overdueLeadFollowUps', client: ACME });
    // No employee: the API does not apply it to the published count.
    expect(Object.fromEntries(await href('publishedToday'))).toEqual({ status: 'PUBLISHED', periodFrom: '2026-11-06', periodTo: TODAY, kpi: 'publishedToday', client: ACME });
  });

  test('a task\'s lead, not a step assignee: Omar\'s overdue list matches his tile though the API also returns a task he only has a step on', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}&employeeId=${OMAR}`);
    await expect(tileValue(page, 'overdue')).toHaveText('2');
    await tile(page, 'overdue').click();
    await expect.poll(() => listed(page, 'tasks')).toBe(2);
    await expect(page.getByText('A7 review overdue')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Lead: Omar Saleh');
    // The API was asked for Omar's tasks — it narrows; the page makes it exact.
    expect(api.log.some((request) => request.path === `/companies/${ACME}/tasks` && request.query.assignedToId === OMAR)).toBe(true);
  });

  test('the two approximate tiles say why their list differs', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    await expect(tileValue(page, 'activeEmployees')).toHaveText('4');

    await tile(page, 'activeEmployees').click();
    await expect(page).toHaveURL(/\/admin\/employees\?status=ACTIVE/);
    await expect(tableRows(page)).toHaveCount(3); // staff only; the client contact is the fourth account
    await expect(page.getByTestId('kpi-origin')).toContainText('client contacts included');
    await expect(page.getByTestId('kpi-origin')).toContainText('does not match the figure exactly');
    await expect(page.getByTestId('kpi-origin').getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await page.goBack();
    await expect(tile(page, 'activeEmployees')).toContainText('includes client accounts');

    await expect(tileValue(page, 'publishedToday')).toHaveText('1');
    await tile(page, 'publishedToday').click();
    await expect.poll(() => listed(page, 'posts')).toBe(2);
    await expect(page.getByTestId('kpi-origin')).toContainText('Posts do not record when they were published');
    await expect(page.getByTestId('kpi-origin')).toContainText('does not match the figure exactly');
    await expect(page.getByTestId('kpi-origin').getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  });

  test('with "All clients", a client-scoped list says it shows one client only', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, '/admin/dashboard');
    await expect(tileValue(page, 'overdue')).toHaveText('6');
    await tile(page, 'overdue').click();
    await expect(page).toHaveURL(/\/tasks\?due=overdue&kpi=overdue&kpiScope=all-clients/);
    await expect(page.getByTestId('kpi-origin')).toContainText('covers every client');
    await expect(page.getByTestId('kpi-origin')).toContainText('this list shows Acme only');
    // The scope warning cannot be dismissed, and survives a reload.
    await expect(page.getByTestId('kpi-origin').getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('kpi-origin')).toContainText('covers every client');
    // The one client's list is still correctly filtered: Acme's 5 overdue tasks, not the agency's 6.
    await expect.poll(() => listed(page, 'tasks')).toBe(5);
  });

  test('an exact list\'s notice can be dismissed; the filters stay', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    await expect(tileValue(page, 'overdue')).toHaveText('5');
    await tile(page, 'overdue').click();
    await expect(page.getByTestId('kpi-origin')).not.toContainText('does not match');
    await page.getByTestId('kpi-origin').getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByTestId('kpi-origin')).toHaveCount(0);
    expect(query(page)).toEqual({ due: 'overdue' });
    await expect.poll(() => listed(page, 'tasks')).toBe(5);
  });

  test('a filter a list cannot apply is reported, never dropped quietly', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/tasks?client=${ACME}&due=period&dueFrom=2026-11-20&dueTo=2026-11-01`);
    await expect(page.getByTestId('ignored-link-filter')).toContainText('not applied');
    await expect.poll(() => listed(page, 'tasks')).toBe(10); // every non-draft Acme task: the filter really is off
    await page.getByTestId('ignored-link-filter').getByRole('button', { name: 'Remove from link' }).click();
    await expect(page.getByTestId('ignored-link-filter')).toHaveCount(0);
    expect(query(page)).toEqual({});

    await page.goto('/leads?due=sometime');
    await expect(page.getByTestId('ignored-link-filter')).toContainText('follow-up filter in this link is not valid');
    // An id that is not a UUID never reaches the API.
    await page.goto(`/tasks?lead=not-a-uuid`);
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Lead:');
    expect(api.log.some((request) => request.query.assignedToId === 'not-a-uuid')).toBe(false);
  });

  test('presets set both dates, light up, and change the dated numbers only', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    const pressed = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(pressed('Today')).toHaveAttribute('aria-pressed', 'true');
    await expect(tile(page, 'dueToday')).toContainText('Due today');

    await pressed('Last 7 days').click();
    await expect.poll(() => query(page)).toEqual({ clientId: ACME, from: '2026-11-06', to: TODAY });
    await expect(pressed('Last 7 days')).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed('Today')).toHaveAttribute('aria-pressed', 'false');
    await expect(tile(page, 'dueToday')).toContainText('Due in period');
    await expect(tileValue(page, 'dueToday')).toHaveText('5');
    await expect(tileValue(page, 'overdue')).toHaveText('5'); // not dated
    await expect(page.getByTestId('dashboard-range')).toContainText('(last 7 days)');

    await pressed('Last 30 days').click();
    await expect.poll(() => query(page)).toEqual({ clientId: ACME, from: '2026-10-14', to: TODAY });
    await expect(tileValue(page, 'dueToday')).toHaveText('6');
    await expect(tileValue(page, 'leadFollowUpsToday')).toHaveText('3');

    await pressed('Today').click();
    await expect.poll(() => query(page)).toEqual({ clientId: ACME, from: TODAY, to: TODAY });
    await expect(tileValue(page, 'dueToday')).toHaveText('2');
    // Each preset asked the API for its own range.
    for (const from of ['2026-11-06', '2026-10-14']) {
      expect(api.overviewRequests().some((request) => request.query.from === from && request.query.to === TODAY && request.query.clientId === ACME)).toBe(true);
    }
  });

  test('a custom range filters the numbers and the list behind them', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    await field(page, 'From').fill('2026-11-08');
    await field(page, 'To').fill('2026-11-10');
    await expect.poll(() => query(page)).toEqual({ clientId: ACME, from: '2026-11-08', to: '2026-11-10' });
    for (const name of ['Today', 'Last 7 days', 'Last 30 days']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'false');
    }
    await expect(page.getByTestId('dashboard-range')).toContainText('custom range');
    await expect(tileValue(page, 'dueToday')).toHaveText('2');

    await tile(page, 'dueToday').click();
    await expect.poll(() => listed(page, 'tasks')).toBe(2);
    await expect(page.getByText('A3 blocked and late')).toBeVisible();
    await expect(page.getByText('A7 review overdue')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText(/Open, due/);
  });

  test('a start after the end is refused with a message and never reaches the API', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?from=2026-11-06&to=${TODAY}`);
    await expect(tileValue(page, 'dueToday')).toHaveText('6');
    await field(page, 'From').fill('2026-11-20');
    await expect(page.getByRole('alert')).toHaveText('The start date must be on or before the end date.');
    await expect(field(page, 'From')).toHaveAttribute('aria-invalid', 'true');
    expect(query(page)).toEqual({ from: '2026-11-06', to: TODAY });
    expect(api.overviewRequests().some((request) => request.query.from === '2026-11-20')).toBe(false);
    await expect(tileValue(page, 'dueToday')).toHaveText('6');

    // A link with a reversed range is refused too, and says so.
    await page.goto('/admin/dashboard?from=2026-11-20&to=2026-11-01');
    await expect(page.getByTestId('dashboard-range')).toContainText('date range in the link was not valid');
    expect(api.overviewRequests().at(-1)!.query).toMatchObject({ from: TODAY, to: TODAY });
  });

  test('client and employee combine; a combination with nothing shows an honest zero and an empty list', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, '/admin/dashboard');
    await field(page, 'Client').selectOption(ACME);
    await field(page, 'Employee').selectOption(OMAR);
    await expect.poll(() => query(page)).toEqual({ clientId: ACME, employeeId: OMAR });
    await expectFigures(page, TABLE[3].values);

    await expect(tile(page, 'overdueLeadFollowUps')).toHaveAttribute('aria-label', /^Overdue follow-ups: 0\./);
    await tile(page, 'overdueLeadFollowUps').click();
    await expect(page).toHaveURL(/\/leads\?/);
    await expect(page.getByText('No leads match these filters')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Assigned to Omar Saleh');
  });

  test('Reset returns to today, every client, every employee', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?from=2026-10-14&to=${TODAY}&clientId=${ACME}&employeeId=${RANA}`);
    await expect(tileValue(page, 'overdue')).toHaveText('2');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect.poll(() => query(page)).toEqual({});
    await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(field(page, 'From')).toHaveValue(TODAY);
    await expect(field(page, 'To')).toHaveValue(TODAY);
    await expect(field(page, 'Client')).toHaveValue('');
    await expect(field(page, 'Employee')).toHaveValue('');
    await expectFigures(page, TABLE[0].values);
  });

  test('Back and Forward move between the dashboard and the list, each with its filters', async ({ page }) => {
    const api = new DashboardStub();
    const dashboard = `/admin/dashboard?from=2026-11-06&to=${TODAY}&clientId=${ACME}&employeeId=${RANA}`;
    await boot(page, api, dashboard);
    await expect(tileValue(page, 'blockedTasks')).toHaveText('1');
    await tile(page, 'blockedTasks').click();
    await expect.poll(() => listed(page, 'tasks')).toBe(1);
    const list = page.url();

    await page.goBack();
    await expect.poll(() => pathAndQuery(page)).toBe(dashboard);
    await expect(field(page, 'From')).toHaveValue('2026-11-06');
    await expect(tileValue(page, 'blockedTasks')).toHaveText('1');

    await page.goForward();
    await expect(page).toHaveURL(list);
    await expect.poll(() => listed(page, 'tasks')).toBe(1);
    await expect(page.getByLabel('Status')).toHaveValue('BLOCKED');
  });

  test('a list link works when opened directly and survives a reload', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/tasks?client=${ACME}&due=overdue&lead=${RANA}&kpi=overdue`);
    await expect.poll(() => listed(page, 'tasks')).toBe(2);
    await expect.poll(() => query(page).client).toBeUndefined();

    await page.reload();
    await expect.poll(() => listed(page, 'tasks')).toBe(2);
    await expect(page.getByRole('group', { name: 'Applied filters' })).toContainText('Overdue');

    await page.goto(`/admin/dashboard?clientId=${BETA}&from=2026-11-06&to=${TODAY}`);
    await page.reload();
    await expect(field(page, 'Client')).toHaveValue(BETA);
    await expect(tileValue(page, 'overdue')).toHaveText('1');
  });

  test('a follow-up filter finds matches beyond the first page of the list', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/leads?client=${ACME}&due=overdue&view=table`);
    // Thirty filler leads come first; the two overdue ones used to sit on page 2, filtered out of page 1.
    await expect(tableRows(page)).toHaveCount(2);
    await expect(page.getByText('L1 call missed this morning')).toBeVisible();
    await expect(page.getByText('L4 a week late')).toBeVisible();
  });

  test('a slow answer for an earlier filter never replaces the current numbers', async ({ page }) => {
    const api = new DashboardStub();
    api.delay((request) => request.path === '/admin/dashboard/overview' && request.query.clientId === ACME, 2_500);
    await boot(page, api, '/admin/dashboard');
    await expect(tileValue(page, 'overdue')).toHaveText('6');

    await field(page, 'Client').selectOption(ACME);
    await field(page, 'Client').selectOption(BETA);
    await expectFigures(page, TABLE[6].values);
    // Let Acme's late answer land, then check nothing moved.
    await page.waitForTimeout(3_000);
    await expectFigures(page, TABLE[6].values);
    expect(query(page)).toEqual({ clientId: BETA });
  });

  test('while loading the grid holds its shape; on failure the tiles stay links and offer a retry', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, '/admin/dashboard');
    const grid = page.locator('.kpi-grid');
    await expect(tileValue(page, 'overdue')).toHaveText('6');
    await fontsSettled(page);
    const loaded = await grid.boundingBox();

    api.delay((request) => request.path === '/admin/dashboard/overview' && request.query.clientId === ACME, 1_500);
    await field(page, 'Client').selectOption(ACME);
    await expect(tileValue(page, 'overdue')).toHaveText('—');
    await expect(grid.locator('a')).toHaveCount(9);
    const loading = await grid.boundingBox();
    await expect(tileValue(page, 'overdue')).toHaveText('5');
    const reloaded = await grid.boundingBox();
    // Same filters, loading versus loaded: no jump. (Against the earlier filter set the scope lines may
    // differ — "· all clients" appears once a client is chosen — which is content, not a loading shift.)
    expect(loaded).not.toBeNull();
    expect(Math.abs(reloaded!.height - loading!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(reloaded!.width - loading!.width)).toBeLessThanOrEqual(1);

    api.overviewFails = true;
    await field(page, 'Client').selectOption(BETA);
    await expect(page.getByRole('alert')).toContainText('Key numbers could not be loaded');
    await expect(grid.locator('a')).toHaveCount(9);
    await expect(tileValue(page, 'overdue')).toHaveText('—');
    api.overviewFails = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(tileValue(page, 'overdue')).toHaveText('1');
  });

  test('keyboard: the tiles follow the filters in tab order and Enter opens one', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    await expect(tileValue(page, 'overdue')).toHaveText('5');
    await page.getByRole('button', { name: 'Reset' }).focus();
    const order: Array<string | null> = [];
    for (let index = 0; index < 9; index += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => document.activeElement?.getAttribute('data-kpi') ?? null));
    }
    expect(order).toEqual(KEYS);

    await tile(page, 'overdue').focus();
    await expect(tile(page, 'overdue')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/tasks\?due=overdue/);
    await expect.poll(() => listed(page, 'tasks')).toBe(5);
  });

  test('phone width: every tile visible and tappable, no sideways scroll', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}`);
    await expect(tileValue(page, 'overdue')).toHaveText('5');
    for (const key of KEYS) {
      await tile(page, key).scrollIntoViewIfNeeded();
      await expect(tile(page, key)).toBeVisible();
      const box = await tile(page, key).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await tile(page, 'blockedTasks').click();
    await expect.poll(() => listed(page, 'tasks')).toBe(2);
  });

  test('accessibility: dashboard and a drill-down list pass axe, in light and dark', async ({ page }) => {
    const api = new DashboardStub();
    await boot(page, api, `/admin/dashboard?clientId=${ACME}&employeeId=${RANA}`);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(`/admin/dashboard?clientId=${ACME}&employeeId=${RANA}`);
      await expect(tileValue(page, 'overdue')).toHaveText('2');
      const dashboard = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(dashboard.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`), `dashboard, ${scheme}`).toEqual([]);

      await tile(page, 'overdue').click();
      await expect.poll(() => listed(page, 'tasks')).toBe(2);
      const list = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(list.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`), `tasks, ${scheme}`).toEqual([]);
    }
  });
});

test.describe('agency timezone', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('"Today" is the Amman date even for a viewer in Los Angeles', async ({ page }) => {
    const api = new DashboardStub();
    // 22:30 UTC: 14:30 on the 12th in Los Angeles, 01:30 on the 13th in Amman.
    await page.clock.setFixedTime(Date.parse('2026-11-12T22:30:00.000Z'));
    await api.attach(page);
    await page.goto(`/admin/dashboard?clientId=${ACME}`);
    await expect(field(page, 'From')).toHaveValue('2026-11-13');
    await expect.poll(() => api.overviewRequests().at(-1)?.query).toMatchObject({ from: '2026-11-13', to: '2026-11-13' });
    await expect(page.getByTestId('dashboard-range')).toContainText('Asia/Amman');
    await expect(page.getByTestId('dashboard-range')).toContainText('(today)');

    // A6 is due at 00:30 on the 13th, Amman time — "today" there, tomorrow in Los Angeles.
    await tile(page, 'dueToday').click();
    await expect(page.getByText('A6 due just after midnight')).toBeVisible();
  });
});
