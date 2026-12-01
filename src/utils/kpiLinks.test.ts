import { describe, expect, it } from 'vitest';
import { KPI_DEFINITIONS, kpiDefinition, kpiDestination, kpiLabel, kpiScopeHint, type KpiKey } from './kpiLinks';

const CLIENT = '00000000-0000-4000-8000-000000000001';
const EMPLOYEE = '20000000-0000-4000-8000-000000000001';
const TODAY = '2026-11-12';

type Combo = { name: string; from: string; to: string; clientId?: string; employeeId?: string };
const COMBOS: Combo[] = [
  { name: 'defaults', from: TODAY, to: TODAY },
  { name: 'range', from: '2026-11-06', to: TODAY },
  { name: 'client', from: TODAY, to: TODAY, clientId: CLIENT },
  { name: 'employee', from: TODAY, to: TODAY, employeeId: EMPLOYEE },
  { name: 'all', from: '2026-10-14', to: TODAY, clientId: CLIENT, employeeId: EMPLOYEE },
];

/** Path plus the query as a plain object, for readable expectations. */
function parts(to: string) {
  const url = new URL(to, 'http://app.test');
  return { path: url.pathname, query: Object.fromEntries(url.searchParams) };
}

/*
  The expected link for every tile under every filter combination. Each row
  states which dashboard filters the tile's API count uses (kpiLinks.ts) —
  those, and only those, travel.
*/
function expected(key: KpiKey, c: Combo): { path: string; query: Record<string, string> } {
  const scope = { kpi: key, ...(c.clientId ? { client: c.clientId } : { kpiScope: 'all-clients' }) };
  switch (key) {
    case 'activeClients':
      return { path: '/admin/clients', query: { status: 'ACTIVE', kpi: key, ...(c.clientId ? { client: c.clientId } : {}) } };
    case 'activeEmployees':
      return { path: '/admin/employees', query: { status: 'ACTIVE', kpi: key, ...(c.employeeId ? { employee: c.employeeId } : {}) } };
    case 'dueToday':
      return { path: '/tasks', query: { due: 'period', dueFrom: c.from, dueTo: c.to, ...(c.employeeId ? { lead: c.employeeId } : {}), ...scope } };
    case 'overdue':
      return { path: '/tasks', query: { due: 'overdue', ...(c.employeeId ? { lead: c.employeeId } : {}), ...scope } };
    case 'blockedTasks':
      return { path: '/tasks', query: { status: 'BLOCKED', ...(c.employeeId ? { lead: c.employeeId } : {}), ...scope } };
    case 'waitingClientApproval':
      return { path: '/posts', query: { status: 'READY_FOR_CLIENT', ...(c.employeeId ? { createdBy: c.employeeId } : {}), ...scope } };
    case 'leadFollowUpsToday':
      return { path: '/leads', query: { due: 'period', dueFrom: c.from, dueTo: c.to, ...(c.employeeId ? { assignee: c.employeeId } : {}), ...scope } };
    case 'overdueLeadFollowUps':
      return { path: '/leads', query: { due: 'overdue', ...(c.employeeId ? { assignee: c.employeeId } : {}), ...scope } };
    case 'publishedToday':
      return { path: '/posts', query: { status: 'PUBLISHED', periodFrom: c.from, periodTo: c.to, ...scope } };
  }
}

describe('KPI destinations', () => {
  it('covers all nine tiles, in the dashboard\'s order', () => {
    expect(KPI_DEFINITIONS.map((definition) => definition.key)).toEqual([
      'activeClients', 'activeEmployees', 'dueToday', 'overdue', 'blockedTasks',
      'waitingClientApproval', 'leadFollowUpsToday', 'overdueLeadFollowUps', 'publishedToday',
    ]);
  });

  for (const definition of KPI_DEFINITIONS) {
    for (const combo of COMBOS) {
      it(`${definition.key} · ${combo.name}`, () => {
        const link = kpiDestination(definition.key, combo);
        expect(parts(link.to)).toEqual(expected(definition.key, combo));
      });
    }
  }

  it('never carries a filter the tile\'s count ignores', () => {
    const all = COMBOS[4];
    // Dates never reach standing or as-of-now counts.
    for (const key of ['activeClients', 'activeEmployees', 'overdue', 'blockedTasks', 'waitingClientApproval', 'overdueLeadFollowUps'] as const) {
      const { query } = parts(kpiDestination(key, all).to);
      expect(Object.values(query)).not.toContain(all.from);
    }
    expect(parts(kpiDestination('activeClients', all).to).query.employee).toBeUndefined();
    expect(parts(kpiDestination('activeEmployees', all).to).query.client).toBeUndefined();
    expect(Object.values(parts(kpiDestination('publishedToday', all).to).query)).not.toContain(EMPLOYEE);
  });

  it('a client-scoped link says "current client only" exactly when the dashboard covers every client', () => {
    for (const definition of KPI_DEFINITIONS) {
      const all = kpiDestination(definition.key, COMBOS[0]).description;
      const one = kpiDestination(definition.key, COMBOS[2]).description;
      expect(all.endsWith(', for the current client only'), definition.key).toBe(definition.clientScopedDestination);
      expect(one).not.toMatch(/current client only/);
    }
  });

  it('the approximate links say how the list differs', () => {
    expect(kpiDestination('publishedToday', COMBOS[2]).description).toMatch(/any date/);
    expect(kpiDestination('activeEmployees', COMBOS[0]).description).toMatch(/client accounts are not listed/);
  });

  it('marks the two tiles no list can reproduce exactly today', () => {
    const approximate = KPI_DEFINITIONS.filter((definition) => kpiDestination(definition.key, COMBOS[0]).match === 'approximate').map((d) => d.key);
    expect(approximate).toEqual(['activeEmployees', 'publishedToday']);
  });
});

describe('KPI labels and scope hints', () => {
  const due = kpiDefinition('dueToday')!;
  const overdue = kpiDefinition('overdue')!;
  const clients = kpiDefinition('activeClients')!;
  const published = kpiDefinition('publishedToday')!;
  const waiting = kpiDefinition('waitingClientApproval')!;

  it('says "today" only when the range is today', () => {
    expect(kpiLabel(due, { from: TODAY, to: TODAY }, TODAY)).toBe('Due today');
    expect(kpiLabel(due, { from: '2026-11-06', to: TODAY }, TODAY)).toBe('Due in period');
    expect(kpiLabel(due, { from: '2026-11-11', to: '2026-11-11' }, TODAY)).toBe('Due in period');
    expect(kpiLabel(overdue, { from: '2026-11-06', to: TODAY }, TODAY)).toBe('Overdue');
  });

  it('says what a number is measured at, and which set filter it ignores', () => {
    expect(kpiScopeHint(clients, { from: TODAY, to: TODAY })).toBe('Current, all dates');
    expect(kpiScopeHint(overdue, { from: TODAY, to: TODAY })).toBe('As of now, all dates');
    expect(kpiScopeHint(due, { from: '2026-11-06', to: TODAY })).toMatch(/2026.*2026/);
    expect(kpiScopeHint(clients, { from: TODAY, to: TODAY, employeeId: EMPLOYEE })).toBe('Current, all dates · all employees');
    expect(kpiScopeHint(kpiDefinition('activeEmployees')!, { from: TODAY, to: TODAY })).toBe('Current, all dates · includes client accounts');
    expect(kpiScopeHint(kpiDefinition('activeEmployees')!, { from: TODAY, to: TODAY, clientId: CLIENT })).toBe('Current, all dates · includes client accounts · all clients');
    expect(kpiScopeHint(published, { from: TODAY, to: TODAY, employeeId: EMPLOYEE })).toMatch(/all employees$/);
    expect(kpiScopeHint(waiting, { from: TODAY, to: TODAY, employeeId: EMPLOYEE })).toBe('As of now, all dates · posts they created');
  });
});
