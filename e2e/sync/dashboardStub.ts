import type { Page, Route } from '@playwright/test';

/*
  A stand-in API for the operations dashboard KPI suite: a small, fixed
  agency whose every count is known (see the table in dashboard-kpi.spec.ts).

  `GET /admin/dashboard/overview` is computed from the fixture with the
  backend's own rules (AdminDashboardService.getOverview, task-draft):
  agency timezone Asia/Amman, inclusive day boundaries, open statuses, drafts
  excluded, and each filter applied only where the backend applies it. The
  list endpoints answer the way the real ones do — including the task list's
  `assignedToId`, which also matches step assignees, and posts that carry no
  publish date. So a mismatch between a tile and its list shows up here as it
  would against the real server.
*/

export const NOW = Date.parse('2026-11-12T09:00:00.000Z'); // 12:00 in Amman, Thursday 12 Nov 2026
export const TODAY = '2026-11-12';

const uuid = (prefix: string, n: number) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ACME = uuid('0', 1);
export const BETA = uuid('0', 2);
export const GAMMA = uuid('0', 3);
export const ADMIN = uuid('a', 0);
export const RANA = uuid('2', 1);
export const OMAR = uuid('2', 2);
export const LINA = uuid('2', 3);
export const CONTACT = uuid('3', 1);

const ADMIN_USER = { id: ADMIN, email: 'ops-admin@example.test', fullName: 'Ops Admin', platformRole: 'AGENCY_ADMIN', status: 'ACTIVE', userType: 'EMPLOYEE' };

const companies = [
  { id: ACME, name: 'Acme', status: 'ACTIVE', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: BETA, name: 'Beta', status: 'ACTIVE', createdAt: '2026-02-01T00:00:00.000Z' },
  { id: GAMMA, name: 'Gamma', status: 'ARCHIVED', createdAt: '2026-03-01T00:00:00.000Z' },
];

const users = [
  { ...ADMIN_USER, clients: [] },
  { id: RANA, email: 'rana@example.test', fullName: 'Rana Haddad', platformRole: 'USER', status: 'ACTIVE', userType: 'EMPLOYEE', clients: [] },
  { id: OMAR, email: 'omar@example.test', fullName: 'Omar Saleh', platformRole: 'USER', status: 'ACTIVE', userType: 'EMPLOYEE', clients: [] },
  { id: LINA, email: 'lina@example.test', fullName: 'Lina Aziz', platformRole: 'USER', status: 'INACTIVE', userType: 'EMPLOYEE', clients: [] },
  // A client contact: counted by the API's "active employees", not listed on the Employees page.
  { id: CONTACT, email: 'owner@acme.example.test', fullName: 'Acme Owner', platformRole: 'USER', status: 'ACTIVE', userType: 'CLIENT', clients: [] },
];

type Task = { id: string; companyId: string; title: string; status: string; dueDate: string | null; assignedToId: string | null; isDraft: boolean; stepAssignees: string[] };
let taskCount = 0;
const task = (companyId: string, title: string, status: string, dueDate: string | null, assignedToId: string | null, extra: Partial<Task> = {}): Task =>
  ({ id: uuid('1', ++taskCount), companyId, title, status, dueDate, assignedToId, isDraft: false, stepAssignees: [], ...extra });

export const tasks: Task[] = [
  task(ACME, 'A1 brief due tonight', 'TODO', '2026-11-12T15:00:00.000Z', RANA),
  task(ACME, 'A2 due at midnight, now late', 'IN_PROGRESS', '2026-11-11T21:00:00.000Z', OMAR),
  task(ACME, 'A3 blocked and late', 'BLOCKED', '2026-11-10T09:00:00.000Z', RANA),
  task(ACME, 'A4 done today', 'DONE', '2026-11-12T10:00:00.000Z', RANA),
  task(ACME, 'A5 blocked, no date', 'BLOCKED', null, OMAR),
  task(ACME, 'A6 due just after midnight', 'TODO', '2026-11-12T21:30:00.000Z', RANA),
  // Rana leads it; Omar has a step on it. The API's assignedToId=Omar returns it; the KPI does not count it for Omar.
  task(ACME, 'A7 review overdue', 'IN_REVIEW', '2026-11-08T09:00:00.000Z', RANA, { stepAssignees: [OMAR] }),
  task(ACME, 'A8 unassigned overdue', 'TODO', '2026-11-07T10:00:00.000Z', null),
  task(ACME, 'A9 canceled', 'CANCELED', '2026-11-09T09:00:00.000Z', RANA),
  task(ACME, 'A10 draft due today', 'TODO', '2026-11-12T12:00:00.000Z', RANA, { isDraft: true }),
  task(ACME, 'A11 three weeks late', 'TODO', '2026-10-20T09:00:00.000Z', OMAR),
  task(BETA, 'B1 due at lunch', 'TODO', '2026-11-12T12:00:00.000Z', RANA),
  task(BETA, 'B2 blocked since November 1', 'BLOCKED', '2026-11-01T09:00:00.000Z', OMAR),
];

type Lead = { id: string; companyId: string; name: string; status: string; source: string; nextFollowUpAt: string | null; assignedToId: string | null; createdAt: string };
let leadCount = 0;
const lead = (companyId: string, name: string, status: string, nextFollowUpAt: string | null, assignedToId: string | null): Lead =>
  ({ id: uuid('4', ++leadCount), companyId, name, status, source: 'WEBSITE', nextFollowUpAt, assignedToId, createdAt: '2026-10-01T09:00:00.000Z' });

export const leads: Lead[] = [
  // Thirty that match nothing, listed first, so the matching leads sit beyond a first page of 25.
  ...Array.from({ length: 30 }, (_, index) => lead(ACME, `Filler ${String(index + 1).padStart(2, '0')}`, 'NEW', '2026-12-15T09:00:00.000Z', null)),
  lead(ACME, 'L1 call missed this morning', 'NEW', '2026-11-12T05:00:00.000Z', RANA),
  lead(ACME, 'L2 call this evening', 'CONTACTED', '2026-11-12T18:00:00.000Z', OMAR),
  lead(ACME, 'L3 won', 'WON', '2026-11-10T09:00:00.000Z', RANA),
  lead(ACME, 'L4 a week late', 'INTERESTED', '2026-11-05T09:00:00.000Z', RANA),
  lead(ACME, 'L5 never scheduled', 'NEW', null, null),
  lead(ACME, 'L6 later this month', 'FOLLOW_UP_LATER', '2026-11-20T09:00:00.000Z', OMAR),
  lead(BETA, 'M1 waiting since yesterday', 'WAITING_DECISION', '2026-11-11T09:00:00.000Z', OMAR),
];

type Post = { id: string; companyId: string; title: string; status: string; createdById: string | null; platform: string; contentType: string; createdAt: string };
let postCount = 0;
const post = (companyId: string, title: string, status: string, createdById: string | null): Post =>
  ({ id: uuid('5', ++postCount), companyId, title, status, createdById, platform: 'INSTAGRAM', contentType: 'POST', createdAt: '2026-11-01T09:00:00.000Z' });

export const posts: Post[] = [
  post(ACME, 'P1 carousel for approval', 'READY_FOR_CLIENT', RANA),
  post(ACME, 'P2 reel for approval', 'READY_FOR_CLIENT', OMAR),
  post(ACME, 'P3 published this morning', 'PUBLISHED', RANA),
  post(ACME, 'P4 published last Sunday', 'PUBLISHED', OMAR),
  post(ACME, 'P5 draft', 'DRAFT', RANA),
  post(BETA, 'Q1 story for approval', 'READY_FOR_CLIENT', RANA),
];

/** Approval-log PUBLISHED events: what "Published today" counts. */
const publishEvents = [
  { postId: posts[2].id, companyId: ACME, at: '2026-11-12T06:00:00.000Z' },
  { postId: posts[3].id, companyId: ACME, at: '2026-11-08T09:00:00.000Z' },
];

// ----------------------------------------------------------- backend rules

const OPEN_TASK = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED'];
const OPEN_LEAD = ['NEW', 'CONTACTED', 'INTERESTED', 'WAITING_DECISION', 'FOLLOW_UP_LATER'];

/** Asia/Amman is UTC+3 all year: a day is [D-1 21:00Z, D 20:59:59.999Z]. */
function ammanDay(ymd: string, end: boolean): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return end ? Date.UTC(y, m - 1, d, 20, 59, 59, 999) : Date.UTC(y, m - 1, d - 1, 21, 0, 0, 0);
}

export interface OverviewQuery { from?: string; to?: string; clientId?: string; employeeId?: string }

export function overview(query: OverviewQuery) {
  const from = query.from ?? TODAY;
  const to = query.to ?? from;
  const start = ammanDay(from, false);
  const end = ammanDay(to, true);
  const within = (iso: string | null) => iso !== null && Date.parse(iso) >= start && Date.parse(iso) <= end;
  const before = (iso: string | null) => iso !== null && Date.parse(iso) < NOW;
  const forClient = <T extends { companyId: string }>(row: T) => !query.clientId || row.companyId === query.clientId;

  const openTasks = tasks.filter((row) => OPEN_TASK.includes(row.status) && !row.isDraft && forClient(row) && (!query.employeeId || row.assignedToId === query.employeeId));
  const openLeads = leads.filter((row) => OPEN_LEAD.includes(row.status) && forClient(row) && (!query.employeeId || row.assignedToId === query.employeeId));

  return {
    activeClients: companies.filter((row) => row.status === 'ACTIVE' && (!query.clientId || row.id === query.clientId)).length,
    activeEmployees: users.filter((row) => row.status === 'ACTIVE' && (!query.employeeId || row.id === query.employeeId)).length,
    dueToday: openTasks.filter((row) => within(row.dueDate)).length,
    overdue: openTasks.filter((row) => before(row.dueDate)).length,
    blockedTasks: openTasks.filter((row) => row.status === 'BLOCKED').length,
    waitingClientApproval: posts.filter((row) => row.status === 'READY_FOR_CLIENT' && forClient(row) && (!query.employeeId || row.createdById === query.employeeId)).length,
    leadFollowUpsToday: openLeads.filter((row) => within(row.nextFollowUpAt)).length,
    overdueLeadFollowUps: openLeads.filter((row) => before(row.nextFollowUpAt)).length,
    // The API does not apply the employee filter to this count.
    publishedToday: publishEvents.filter((row) => forClient(row) && within(row.at)).length,
    range: { from: new Date(start).toISOString(), to: new Date(end).toISOString() },
  };
}

// ------------------------------------------------------------------ server

function wireTask(row: Task) {
  const person = (id: string | null) => users.find((user) => user.id === id) ?? null;
  return {
    id: row.id, companyId: row.companyId, title: row.title, description: '', status: row.status, priority: 'MEDIUM',
    taskTypes: ['DESIGN'], customTaskType: null, isDraft: row.isDraft, assignedToId: row.assignedToId, assignedTo: person(row.assignedToId),
    assignees: [], approverId: null, approver: null, submittedForReviewAt: null, reviewedAt: null, reviewNote: null,
    dueDate: row.dueDate, createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z',
  };
}

export interface LoggedRequest { method: string; path: string; query: Record<string, string> }

export class DashboardStub {
  readonly log: LoggedRequest[] = [];
  private delays: Array<{ match: (request: LoggedRequest) => boolean; ms: number }> = [];
  overviewFails = false;

  /** Answer matching requests late — a slow response racing a newer one. */
  delay(match: (request: LoggedRequest) => boolean, ms: number) {
    this.delays.push({ match, ms });
  }

  overviewRequests() {
    return this.log.filter((request) => request.path === '/admin/dashboard/overview');
  }

  async attach(page: Page) {
    await page.route('**/api/**', (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const entry: LoggedRequest = { method: request.method(), path, query: Object.fromEntries(url.searchParams) };
    this.log.push(entry);

    const delay = this.delays.find((candidate) => candidate.match(entry));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay.ms));

    const [status, body] = this.answer(entry.method, path, url.searchParams);
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
  }

  private answer(method: string, path: string, params: URLSearchParams): [number, unknown] {
    if (method !== 'GET') {
      if (path === '/auth/refresh') return [200, { accessToken: 'stub-token', user: ADMIN_USER }];
      return [200, {}];
    }
    if (path === '/auth/me') return [200, { user: ADMIN_USER }];
    if (path === '/me/memberships') return [200, []];
    if (path === '/companies') return [200, companies];
    if (path === '/users') {
      const type = params.get('type');
      return [200, users.filter((user) => !type || (type === 'employees' ? user.userType === 'EMPLOYEE' : user.userType === 'CLIENT'))];
    }
    if (path === '/notifications') return [200, []];
    if (path === '/notifications/unread-count') return [200, { count: 0 }];
    if (path === '/me/notification-preferences') return [200, { mutedTypes: [], emailDigest: true }];
    if (path === '/me/approval-queue') return [200, { items: [], total: 0, limit: 25, offset: 0 }];

    if (path === '/admin/dashboard/overview') {
      if (this.overviewFails) return [500, { statusCode: 500, message: 'Overview failed' }];
      return [200, overview(Object.fromEntries(params) as OverviewQuery)];
    }
    // Every other widget: not shipped on this stub. The app renders "Not connected yet".
    if (path.startsWith('/admin/')) return [404, { statusCode: 404, message: `Cannot GET /api${path}` }];

    const match = path.match(/^\/companies\/([^/]+)(\/.*)?$/);
    if (!match) return [200, []];
    const [, companyId, rest = ''] = match;

    if (rest === '/tasks') {
      if (params.get('drafts') === 'true') return [200, []];
      const status = params.get('status');
      const assignee = params.get('assignedToId');
      return [200, tasks
        .filter((row) => row.companyId === companyId && !row.isDraft)
        .filter((row) => !status || row.status === status)
        // As the API does: the lead, or anyone with a step on the task.
        .filter((row) => !assignee || row.assignedToId === assignee || row.stepAssignees.includes(assignee))
        .map(wireTask)];
    }
    if (rest === '/leads') {
      const status = params.get('status');
      const assignee = params.get('assignedToId');
      const rows = leads
        .filter((row) => row.companyId === companyId)
        .filter((row) => !status || row.status === status)
        .filter((row) => !assignee || row.assignedToId === assignee);
      const limit = Number(params.get('limit') ?? 25);
      const offset = Number(params.get('offset') ?? 0);
      return [200, { items: rows.slice(offset, offset + limit), total: rows.length, limit, offset }];
    }
    if (rest === '/members') {
      // Rana and Omar work on every client.
      return [200, [RANA, OMAR].map((userId, index) => {
        const person = users.find((user) => user.id === userId)!;
        return { id: `m-${companyId}-${index}`, companyId, userId, roles: ['ACCOUNT_MANAGER'], role: 'ACCOUNT_MANAGER', status: 'ACTIVE', user: { id: userId, fullName: person.fullName, email: person.email } };
      })];
    }
    if (rest === '/posts') {
      const status = params.get('status');
      return [200, posts.filter((row) => row.companyId === companyId && (!status || row.status === status))];
    }
    return [200, []];
  }
}
