import { appRoutes } from '@/config/appRoutes';
import { formatYmdRange } from '@/utils/agencyTime';
import type { AdminOverview, DashboardFilters } from '@/types/domain';

/*
  The operations dashboard's nine KPI tiles, what each one counts, and the
  list behind it.

  Every rule below is read from the API, not assumed — backend
  `AdminDashboardService.getOverview` (manaf88/CRM-PLATFORM, task-draft):

    activeClients          companies.status = ACTIVE                      client: c.id    employee: —           dates: —
    activeEmployees        users.status = ACTIVE (every account type)     client: —       employee: u.id        dates: —
    dueToday               open*, not draft, dueDate in [from, to]        client: ✓       employee: assignedToId dates: ✓
    overdue                open*, not draft, dueDate < now                client: ✓       employee: assignedToId dates: —
    blockedTasks           status = BLOCKED, not draft                    client: ✓       employee: assignedToId dates: —
    waitingClientApproval  post.status = READY_FOR_CLIENT                 client: ✓       employee: createdById dates: —
    leadFollowUpsToday     open lead**, nextFollowUpAt in [from, to]      client: ✓       employee: assignedToId dates: ✓
    overdueLeadFollowUps   open lead**, nextFollowUpAt < now              client: ✓       employee: assignedToId dates: —
    publishedToday         approval-log PUBLISHED events in [from, to]    client: ✓       employee: —           dates: ✓

    *  open task = TODO | IN_PROGRESS | IN_REVIEW | BLOCKED
    ** open lead = anything but WON | LOST
    [from, to] = 00:00 on `from` to 23:59:59.999 on `to`, agency timezone.

  The query-string names the destination pages read are defined here and
  nowhere else, so a link and the page that honours it cannot drift apart.
  They are frontend routes only — none is sent to the API as-is.
*/

export type KpiKey = keyof AdminOverview;

/** The query-string keys destination pages read. */
export const KPI_PARAMS = {
  /** Which tile the person came from. Drives the explanatory notice. */
  kpi: 'kpi',
  /** `all-clients` when the dashboard figure was not narrowed to one client. */
  kpiScope: 'kpiScope',
  /** Client-scoped pages: switch to this client's workspace (then dropped from the URL). */
  client: 'client',
  /** Tasks and Leads: `overdue` or `period`. */
  due: 'due',
  dueFrom: 'dueFrom',
  dueTo: 'dueTo',
  /** Tasks: the task's lead (`assignedToId`) — the person the dashboard's employee filter means. */
  lead: 'lead',
  /** Leads: the lead's owner (`assignedToId`). */
  assignee: 'assignee',
  /** Posts: who created the post (`createdById`). */
  createdBy: 'createdBy',
  /** Posts: the period a published-count link was for. Informational — posts carry no publish date. */
  periodFrom: 'periodFrom',
  periodTo: 'periodTo',
  /** Admin Clients / Employees: show just this one record. */
  focusClient: 'client',
  focusEmployee: 'employee',
  status: 'status',
} as const;

export const ALL_CLIENTS_SCOPE = 'all-clients';

/** How a tile's count relates to the dashboard's date range. */
export type KpiBasis =
  /** Standing totals: the record's current state. The dates never apply. */
  | 'standing'
  /** Counted inside the selected From–To range. */
  | 'period'
  /** Measured against the current moment ("past due now"). The dates never apply. */
  | 'now';

/**
 * How exactly the destination reproduces the tile's number.
 *
 * `exact` — same rows, same count.
 * `approximate` — the destination cannot apply one of the KPI's conditions
 *   with the data the API returns today; the notice on arrival says which.
 */
export type KpiMatch = 'exact' | 'approximate';

export interface KpiDefinition {
  key: KpiKey;
  /** Label for a one-day range that is today. */
  label: string;
  /** Label once the range is anything other than "today". */
  periodLabel?: string;
  tone: 'accent' | 'info' | 'warning' | 'success' | 'neutral';
  basis: KpiBasis;
  /** Does the client dropdown narrow this number? */
  client: boolean;
  /** What the employee dropdown means for this number, or null if it does not apply. */
  employee: 'self' | 'task lead' | 'lead owner' | 'post author' | null;
  /** True when the list behind the tile is one client's workspace. */
  clientScopedDestination: boolean;
  /**
   * Shown under the number, always: something about the API's definition a
   * reader would otherwise get wrong. Only where the label alone misleads.
   */
  caveat?: string;
}

export const KPI_DEFINITIONS: readonly KpiDefinition[] = [
  { key: 'activeClients', label: 'Active clients', tone: 'accent', basis: 'standing', client: true, employee: null, clientScopedDestination: false },
  // The API counts every ACTIVE user account, client contacts included (backend D-1).
  { key: 'activeEmployees', label: 'Active employees', tone: 'accent', basis: 'standing', client: false, employee: 'self', clientScopedDestination: false, caveat: 'includes client accounts' },
  { key: 'dueToday', label: 'Due today', periodLabel: 'Due in period', tone: 'info', basis: 'period', client: true, employee: 'task lead', clientScopedDestination: true },
  { key: 'overdue', label: 'Overdue', tone: 'warning', basis: 'now', client: true, employee: 'task lead', clientScopedDestination: true },
  { key: 'blockedTasks', label: 'Blocked tasks', tone: 'warning', basis: 'now', client: true, employee: 'task lead', clientScopedDestination: true },
  { key: 'waitingClientApproval', label: 'Waiting on clients', tone: 'info', basis: 'now', client: true, employee: 'post author', clientScopedDestination: true },
  { key: 'leadFollowUpsToday', label: 'Follow-ups today', periodLabel: 'Follow-ups in period', tone: 'neutral', basis: 'period', client: true, employee: 'lead owner', clientScopedDestination: true },
  { key: 'overdueLeadFollowUps', label: 'Overdue follow-ups', tone: 'warning', basis: 'now', client: true, employee: 'lead owner', clientScopedDestination: true },
  { key: 'publishedToday', label: 'Published today', periodLabel: 'Published in period', tone: 'success', basis: 'period', client: true, employee: null, clientScopedDestination: true },
];

export function kpiDefinition(key: string | null | undefined): KpiDefinition | undefined {
  return KPI_DEFINITIONS.find((definition) => definition.key === key);
}

type Range = Required<Pick<DashboardFilters, 'from' | 'to'>> & Pick<DashboardFilters, 'clientId' | 'employeeId'>;

/** The tile's label for this range: "Due today" only when the range is today. */
export function kpiLabel(definition: KpiDefinition, filters: Pick<DashboardFilters, 'from' | 'to'>, today: string): string {
  if (definition.basis !== 'period' || !definition.periodLabel) return definition.label;
  return filters.from === today && filters.to === today ? definition.label : definition.periodLabel;
}

/** The small print under a number: what time it is measured at, and any filter it ignores. */
export function kpiScopeHint(definition: KpiDefinition, filters: Pick<DashboardFilters, 'from' | 'to' | 'clientId' | 'employeeId'>): string {
  const parts: string[] = [];
  if (definition.basis === 'standing') parts.push('Current, all dates');
  else if (definition.basis === 'now') parts.push('As of now, all dates');
  else parts.push(filters.from && filters.to ? formatYmdRange(filters.from, filters.to) : 'Selected period');
  if (definition.caveat) parts.push(definition.caveat);
  if (filters.clientId && !definition.client) parts.push('all clients');
  if (filters.employeeId) {
    if (definition.employee === null) parts.push('all employees');
    else if (definition.employee === 'post author') parts.push('posts they created');
  }
  return parts.join(' · ');
}

export interface KpiDestination {
  /** Path and query string. */
  to: string;
  /** What the link opens, for the accessible name: "overdue tasks". */
  description: string;
  match: KpiMatch;
}

function withQuery(path: string, entries: Array<[string, string | undefined]>): string {
  const params = new URLSearchParams();
  entries.forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/**
 * Where a tile goes, carrying every dashboard filter that shaped its number —
 * and none that did not.
 */
export function kpiDestination(key: KpiKey, filters: Range): KpiDestination {
  const destination = kpiDestinationFor(key, filters);
  // With "All clients" the number is agency-wide but the list is one workspace: the link must say so (backend D-3).
  if (!filters.clientId && kpiDefinition(key)?.clientScopedDestination) {
    return { ...destination, description: `${destination.description}, for the current client only` };
  }
  return destination;
}

function kpiDestinationFor(key: KpiKey, filters: Range): KpiDestination {
  const { from, to, clientId, employeeId } = filters;
  const scope: Array<[string, string | undefined]> = [
    [KPI_PARAMS.kpi, key],
    [KPI_PARAMS.client, clientId],
    [KPI_PARAMS.kpiScope, clientId ? undefined : ALL_CLIENTS_SCOPE],
  ];

  switch (key) {
    case 'activeClients':
      return {
        to: withQuery(appRoutes.adminClients, [[KPI_PARAMS.status, 'ACTIVE'], [KPI_PARAMS.focusClient, clientId], [KPI_PARAMS.kpi, key]]),
        description: clientId ? 'the selected client, if active' : 'active clients',
        match: 'exact',
      };
    case 'activeEmployees':
      return {
        to: withQuery(appRoutes.adminEmployees, [[KPI_PARAMS.status, 'ACTIVE'], [KPI_PARAMS.focusEmployee, employeeId], [KPI_PARAMS.kpi, key]]),
        description: employeeId ? 'the selected employee, if active, on the staff list' : 'active staff (client accounts are not listed)',
        // The API counts every active user account, client contacts included; the page lists staff.
        match: 'approximate',
      };
    case 'dueToday':
      return {
        to: withQuery(appRoutes.tasks, [[KPI_PARAMS.due, 'period'], [KPI_PARAMS.dueFrom, from], [KPI_PARAMS.dueTo, to], [KPI_PARAMS.lead, employeeId], ...scope]),
        description: `open tasks due ${formatYmdRange(from, to)}`,
        match: 'exact',
      };
    case 'overdue':
      return {
        to: withQuery(appRoutes.tasks, [[KPI_PARAMS.due, 'overdue'], [KPI_PARAMS.lead, employeeId], ...scope]),
        description: 'overdue tasks',
        match: 'exact',
      };
    case 'blockedTasks':
      return {
        to: withQuery(appRoutes.tasks, [[KPI_PARAMS.status, 'BLOCKED'], [KPI_PARAMS.lead, employeeId], ...scope]),
        description: 'blocked tasks',
        match: 'exact',
      };
    case 'waitingClientApproval':
      return {
        to: withQuery(appRoutes.posts, [[KPI_PARAMS.status, 'READY_FOR_CLIENT'], [KPI_PARAMS.createdBy, employeeId], ...scope]),
        description: 'posts waiting on the client',
        match: 'exact',
      };
    case 'leadFollowUpsToday':
      return {
        to: withQuery(appRoutes.leads, [[KPI_PARAMS.due, 'period'], [KPI_PARAMS.dueFrom, from], [KPI_PARAMS.dueTo, to], [KPI_PARAMS.assignee, employeeId], ...scope]),
        description: `lead follow-ups due ${formatYmdRange(from, to)}`,
        match: 'exact',
      };
    case 'overdueLeadFollowUps':
      return {
        to: withQuery(appRoutes.leads, [[KPI_PARAMS.due, 'overdue'], [KPI_PARAMS.assignee, employeeId], ...scope]),
        description: 'overdue lead follow-ups',
        match: 'exact',
      };
    case 'publishedToday':
      return {
        // The employee filter is deliberately not carried: the API does not apply it to this count.
        to: withQuery(appRoutes.posts, [[KPI_PARAMS.status, 'PUBLISHED'], [KPI_PARAMS.periodFrom, from], [KPI_PARAMS.periodTo, to], ...scope]),
        description: 'published posts of any date (posts carry no publish date yet)',
        // Posts carry no publish timestamp, so the list cannot apply the date range.
        match: 'approximate',
      };
    default: {
      const unreachable: never = key;
      return unreachable;
    }
  }
}
