import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchesLeadFollowUp, matchesPostAuthor, matchesTaskDrillDown } from './kpiDrillDown';
import type { LeadStatus, TaskStatus } from '@/types/domain';

const NOW = Date.UTC(2026, 10, 12, 9); // 12:00, 12 Nov, Amman
const LEAD = '20000000-0000-4000-8000-000000000001';
const OTHER = '20000000-0000-4000-8000-000000000002';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

const task = (status: TaskStatus, dueDate: string | undefined, assignedToId: string | null = LEAD) => ({ status, dueDate, assignedToId });
const none = { due: '' as const, dueFrom: '', dueTo: '', lead: '' };

describe('task drill-down (Due today / Overdue / Blocked)', () => {
  it('overdue: open and past due now — every open status, never DONE or CANCELED', () => {
    const past = '2026-11-12T08:59:00.000Z';
    const rule = { ...none, due: 'overdue' as const };
    for (const status of ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED'] as const) expect(matchesTaskDrillDown(task(status, past), rule)).toBe(true);
    for (const status of ['DONE', 'CANCELED'] as const) expect(matchesTaskDrillDown(task(status, past), rule)).toBe(false);
    expect(matchesTaskDrillDown(task('TODO', '2026-11-12T09:01:00.000Z'), rule)).toBe(false);
    expect(matchesTaskDrillDown(task('TODO', undefined), rule)).toBe(false);
  });

  it('period: open and due inside the agency days, both ends inclusive', () => {
    const rule = { ...none, due: 'period' as const, dueFrom: '2026-11-12', dueTo: '2026-11-12' };
    expect(matchesTaskDrillDown(task('TODO', '2026-11-11T21:00:00.000Z'), rule)).toBe(true); // 00:00 Amman
    expect(matchesTaskDrillDown(task('TODO', '2026-11-12T20:59:59.999Z'), rule)).toBe(true); // 23:59:59.999 Amman
    expect(matchesTaskDrillDown(task('TODO', '2026-11-11T20:59:59.999Z'), rule)).toBe(false);
    // Already past due earlier today still counts as due today — the API does the same.
    expect(matchesTaskDrillDown(task('IN_PROGRESS', '2026-11-12T05:00:00.000Z'), rule)).toBe(true);
    expect(matchesTaskDrillDown(task('DONE', '2026-11-12T12:00:00.000Z'), rule)).toBe(false);
  });

  it('lead: the task\'s own lead only, not a step assignee', () => {
    const rule = { ...none, lead: LEAD };
    expect(matchesTaskDrillDown(task('BLOCKED', undefined, LEAD), rule)).toBe(true);
    expect(matchesTaskDrillDown(task('BLOCKED', undefined, OTHER), rule)).toBe(false);
    expect(matchesTaskDrillDown(task('BLOCKED', undefined, null), rule)).toBe(false);
  });

  it('no rule keeps everything', () => {
    expect(matchesTaskDrillDown(task('DONE', undefined, null), none)).toBe(true);
  });
});

describe('lead follow-up drill-down', () => {
  const lead = (status: LeadStatus, nextFollowUpAt: string | undefined) => ({ status, nextFollowUpAt });
  const today = { due: 'period' as const, dueFrom: '2026-11-12', dueTo: '2026-11-12' };
  const overdue = { due: 'overdue' as const, dueFrom: '', dueTo: '' };

  it('period counts the whole day, including a follow-up already missed this morning', () => {
    expect(matchesLeadFollowUp(lead('NEW', '2026-11-12T05:00:00.000Z'), today)).toBe(true);
    expect(matchesLeadFollowUp(lead('CONTACTED', '2026-11-12T20:00:00.000Z'), today)).toBe(true);
    expect(matchesLeadFollowUp(lead('NEW', '2026-11-12T21:00:00.000Z'), today)).toBe(false);
  });

  it('overdue: open and before now', () => {
    expect(matchesLeadFollowUp(lead('FOLLOW_UP_LATER', '2026-11-01T09:00:00.000Z'), overdue)).toBe(true);
    expect(matchesLeadFollowUp(lead('NEW', '2026-11-12T09:30:00.000Z'), overdue)).toBe(false);
  });

  it('closed leads (WON, LOST) and leads with no date never match', () => {
    expect(matchesLeadFollowUp(lead('WON', '2026-11-01T09:00:00.000Z'), overdue)).toBe(false);
    expect(matchesLeadFollowUp(lead('LOST', '2026-11-12T10:00:00.000Z'), today)).toBe(false);
    expect(matchesLeadFollowUp(lead('NEW', undefined), today)).toBe(false);
  });
});

describe('post author drill-down', () => {
  it('matches the creator; no author filter keeps everything', () => {
    expect(matchesPostAuthor({ createdById: LEAD }, LEAD)).toBe(true);
    expect(matchesPostAuthor({ createdById: OTHER }, LEAD)).toBe(false);
    expect(matchesPostAuthor({ createdById: null }, LEAD)).toBe(false);
    expect(matchesPostAuthor({ createdById: null }, '')).toBe(true);
  });
});
