import { describe, expect, it } from 'vitest';
import type { AppNotification } from '@/types/domain';
import { CompanyMembershipRole } from '@/types/domain';
import { hasPermission, type Permission } from '@/utils/permissions';
import { notificationLink, type NotificationViewer } from './notificationMeta';

/*
  PO-07: a notification opens what its reader may open on that
  client, and nothing that would bounce them or answer "not your role".
*/
const R = CompanyMembershipRole;
const about = (entityType: string, entityId = 'x1') => ({ id: 'n1', type: 'TASK_ASSIGNED', entityType, entityId } as unknown as AppNotification);
const viewer = (mode: 'agency' | 'client', ...roles: CompanyMembershipRole[]): NotificationViewer => ({
  mode,
  can: (permission: Permission) => hasPermission(roles, permission),
});

describe('notificationLink, per reader', () => {
  it('a client portal reader is never sent to a task or a lead', () => {
    expect(notificationLink(about('TASK'), viewer('client', R.CLIENT_OWNER))).toBeNull();
    expect(notificationLink(about('LEAD'), viewer('client', R.CLIENT_REVIEWER))).toBeNull();
    expect(notificationLink(about('MEMBERSHIP'), viewer('client', R.CLIENT_OWNER))).toBeNull();
  });

  it('posts open for everyone', () => {
    expect(notificationLink(about('POST', 'p1'), viewer('client', R.CLIENT_REVIEWER))).toBe('/posts/p1');
    expect(notificationLink(about('POST', 'p1'), viewer('agency', R.DESIGNER))).toBe('/posts/p1');
  });

  it('PO-07 report ready: the report for an Account Manager, Reports for a Client Owner, nothing for a Reviewer', () => {
    expect(notificationLink(about('REPORT', 'r1'), viewer('agency', R.ACCOUNT_MANAGER))).toBe('/reports/r1');
    expect(notificationLink(about('REPORT', 'r1'), viewer('client', R.CLIENT_OWNER))).toBe('/reports');
    expect(notificationLink(about('REPORT', 'r1'), viewer('client', R.CLIENT_REVIEWER))).toBeNull();
    expect(notificationLink(about('REPORT', 'r1'), viewer('agency', R.DESIGNER))).toBeNull();
  });

  it('PO-07 invitation created / accepted: Members for whoever manages members', () => {
    expect(notificationLink(about('INVITATION'), viewer('agency', R.ACCOUNT_MANAGER))).toBe('/members');
    expect(notificationLink(about('INVITATION'), viewer('agency', R.SUPPORTER))).toBe('/members');
    expect(notificationLink(about('INVITATION'), viewer('agency', R.DESIGNER))).toBeNull();
  });

  it('staff keep their task and lead links', () => {
    expect(notificationLink(about('TASK', 't1'), viewer('agency', R.DESIGNER))).toBe('/tasks/t1');
    expect(notificationLink(about('LEAD', 'l1'), viewer('agency', R.SALES_AGENT))).toBe('/leads/l1');
  });

  it('with no reader given, links are the plain targets, as before', () => {
    expect(notificationLink(about('TASK', 't1'))).toBe('/tasks/t1');
    expect(notificationLink(about('REPORT', 'r1'))).toBe('/reports/r1');
    expect(notificationLink(about('INVITATION'))).toBe('/members');
  });
});
