import { describe, expect, it } from 'vitest';
import {
  STATUS_OPTIONS,
  byWaitingLongest,
  canCancelTask,
  canReview,
  canSubmitForReview,
  formatWaiting,
  isWaitingLong,
  needsApprover,
  statusOptionsFor,
} from './taskReview';
import { CompanyMembershipRole, TaskStatus, type Task } from '@/types/domain';
import { hasPermission } from '@/utils/permissions';

const assignee = { userId: 'jessika', isAdmin: false };
const approver = { userId: 'omar', isAdmin: false };
const bystander = { userId: 'yasin', isAdmin: false };
const admin = { userId: 'admin', isAdmin: true };

const task = { status: 'IN_PROGRESS' as const, assignedToId: 'jessika', approverId: 'omar' };

describe('status control', () => {
  it('never offers IN_REVIEW — the status endpoint refuses it in both directions', () => {
    expect(STATUS_OPTIONS).not.toContain('IN_REVIEW');
    expect(STATUS_OPTIONS).toContain('CANCELED');
  });
});

describe('canSubmitForReview', () => {
  it('is the lead or an admin, from TODO or IN_PROGRESS', () => {
    expect(canSubmitForReview(task, assignee)).toBe(true);
    expect(canSubmitForReview({ ...task, status: 'TODO' }, assignee)).toBe(true);
    expect(canSubmitForReview(task, admin)).toBe(true);
  });

  it('refuses everybody else, and any other status', () => {
    expect(canSubmitForReview(task, approver)).toBe(false);
    expect(canSubmitForReview(task, bystander)).toBe(false);
    expect(canSubmitForReview({ ...task, status: 'DONE' }, assignee)).toBe(false);
    expect(canSubmitForReview({ ...task, status: 'IN_REVIEW' }, assignee)).toBe(false);
    expect(canSubmitForReview({ ...task, status: 'BLOCKED' }, assignee)).toBe(false);
  });

  it('is anybody on the task in any role, not only the lead', () => {
    const designer = { userId: 'yasin', isAdmin: false };
    const withPeople = { ...task, assignees: [
      { id: 'a1', userId: 'jessika', role: 'ACCOUNT_MANAGER' as const },
      { id: 'a2', userId: 'yasin', role: 'DESIGNER' as const },
    ] };
    expect(canSubmitForReview(withPeople, designer)).toBe(true);
    expect(canSubmitForReview(withPeople, approver)).toBe(false);
    expect(canSubmitForReview({ ...withPeople, status: 'DONE' }, designer)).toBe(false);
  });

  it('does not depend on an approver being set — that is the 422 the picker handles', () => {
    const { approverId: _ignored, ...withoutApprover } = task;
    expect(canSubmitForReview(withoutApprover, assignee)).toBe(true);
  });
});

describe('canReview', () => {
  const inReview = { ...task, status: 'IN_REVIEW' as const };

  it('is the approver or an admin, only while in review', () => {
    expect(canReview(inReview, approver)).toBe(true);
    expect(canReview(inReview, admin)).toBe(true);
    expect(canReview(inReview, assignee)).toBe(false);
    expect(canReview(inReview, bystander)).toBe(false);
    expect(canReview(task, approver)).toBe(false);
  });

  it('lets an admin decide a task that has no approver at all', () => {
    expect(canReview({ ...inReview, approverId: null }, admin)).toBe(true);
    expect(canReview({ ...inReview, approverId: null }, approver)).toBe(false);
  });
});

describe('needsApprover', () => {
  it('flags only tasks that are in review with nobody named', () => {
    expect(needsApprover({ status: 'IN_REVIEW', approverId: null })).toBe(true);
    expect(needsApprover({ status: 'IN_REVIEW', approverId: 'omar' })).toBe(false);
    expect(needsApprover({ status: 'TODO', approverId: null })).toBe(false);
  });
});

describe('waiting age', () => {
  const now = new Date('2026-09-20T12:00:00Z').getTime();

  it('formats from submittedForReviewAt', () => {
    expect(formatWaiting('2026-09-20T11:59:50Z', now)).toBe('just now');
    expect(formatWaiting('2026-09-20T11:20:00Z', now)).toBe('40m');
    expect(formatWaiting('2026-09-20T03:00:00Z', now)).toBe('9h');
    expect(formatWaiting('2026-09-18T09:00:00Z', now)).toBe('2d 3h');
    expect(formatWaiting('2026-09-17T12:00:00Z', now)).toBe('3d');
    expect(formatWaiting(null, now)).toBe('—');
  });

  it('calls a day or more "long"', () => {
    expect(isWaitingLong('2026-09-19T12:00:00Z', now)).toBe(true);
    expect(isWaitingLong('2026-09-19T12:00:01Z', now)).toBe(false);
    expect(isWaitingLong(undefined, now)).toBe(false);
  });

  it('sorts oldest submission first', () => {
    const rows = [
      { submittedForReviewAt: '2026-09-19T12:00:00Z' },
      { submittedForReviewAt: '2026-09-17T12:00:00Z' },
      { submittedForReviewAt: '2026-09-18T12:00:00Z' },
    ];
    expect([...rows].sort(byWaitingLongest).map((row) => row.submittedForReviewAt)).toEqual([
      '2026-09-17T12:00:00Z',
      '2026-09-18T12:00:00Z',
      '2026-09-19T12:00:00Z',
    ]);
  });
});

describe('PO-02: closing and cancelling a task', () => {
  const task = (over: Partial<Task> = {}) => ({ status: TaskStatus.IN_PROGRESS, approverId: null, createdById: 'creator', ...over }) as Task;
  const staff = { userId: 'someone', isAdmin: false, roleMayCancel: false };

  it('with an approver, Done is not offered: the task closes through Approve', () => {
    expect(statusOptionsFor(task({ approverId: 'omar' }), { canCancel: true })).not.toContain(TaskStatus.DONE);
    expect(statusOptionsFor(task(), { canCancel: true })).toContain(TaskStatus.DONE);
  });

  it('keeps the current status listed, so a task already Done still shows Done', () => {
    expect(statusOptionsFor(task({ approverId: 'omar', status: TaskStatus.DONE }), { canCancel: false })).toContain(TaskStatus.DONE);
    expect(statusOptionsFor(task({ status: TaskStatus.CANCELED }), { canCancel: false })).toContain(TaskStatus.CANCELED);
  });

  it('offers Canceled only to someone who may cancel', () => {
    expect(statusOptionsFor(task(), { canCancel: false })).not.toContain(TaskStatus.CANCELED);
    expect(statusOptionsFor(task(), { canCancel: true })).toContain(TaskStatus.CANCELED);
  });

  it('never offers In review from the status control', () => {
    expect(statusOptionsFor(task(), { canCancel: true })).not.toContain(TaskStatus.IN_REVIEW);
  });

  it('cancel: the creator, an assigner role, or a platform admin — nobody else', () => {
    expect(canCancelTask(task(), staff)).toBe(false);
    expect(canCancelTask(task(), { ...staff, userId: 'creator' })).toBe(true);
    expect(canCancelTask(task(), { ...staff, roleMayCancel: true })).toBe(true);
    expect(canCancelTask(task(), { ...staff, isAdmin: true })).toBe(true);
    // No creator on record and no signed-in id: not the creator.
    expect(canCancelTask(task({ createdById: undefined }), { ...staff, userId: null })).toBe(false);
  });

  it('tasks:cancel is exactly the assigner roles', () => {
    const R = CompanyMembershipRole;
    const allowed = Object.values(R).filter((role) => hasPermission([role], 'tasks:cancel')).sort();
    expect(allowed).toEqual([R.ACCOUNT_MANAGER, R.ART_DIRECTOR, R.MARKETING_MANAGER, R.SOCIAL_MEDIA_MANAGER, R.SUPPORTER].sort());
  });
});
