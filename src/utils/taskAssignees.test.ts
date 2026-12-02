import { describe, expect, it, vi } from 'vitest';
import type { TaskAssignee } from '@/types/domain';
import {
  TASK_ASSIGNEE_ROLES,
  duplicateAssigneeIndexes,
  isOnTask,
  readAssigneeChanges,
  sameAssignees,
  sortAssignees,
  suggestTaskRole,
  taskRoleLabel,
  taskRolesLabel,
} from './taskAssignees';

// Both role releases on, as on an API confirmed on 144564a; the off state is tested at the end of this file.
vi.hoisted(() => {
  vi.stubEnv('VITE_VIDEO_ROLES', 'true');
  vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', 'true');
});

const row = (userId: string, role: TaskAssignee['role'], fullName = userId): TaskAssignee => ({
  id: `${userId}-${role}`,
  userId,
  role,
  user: { id: userId, email: `${userId}@x.test`, fullName },
});

describe('task roles', () => {
  it('are the twelve the API accepts (144564a), in its order, CONTENT_CREATOR and all five new roles included', () => {
    expect(TASK_ASSIGNEE_ROLES).toEqual([
      'ACCOUNT_MANAGER', 'SUPPORTER', 'MARKETING_MANAGER', 'ART_DIRECTOR', 'DESIGNER', 'VIDEO_EDITOR', 'VIDEOGRAPHER',
      'SOFTWARE_DEVELOPER', 'COPYWRITER', 'CONTENT_CREATOR', 'SOCIAL_MEDIA_MANAGER', 'SALES_AGENT',
    ]);
  });

  it.each([
    ['SUPPORTER', 'Supporter', 'داعم'],
    ['MARKETING_MANAGER', 'Marketing Manager', 'مدير التسويق'],
    ['SOFTWARE_DEVELOPER', 'Software Developer', 'مطوّر برمجيات'],
  ])('names %s as the backend guide does: "%s", "%s"', (role, english, arabic) => {
    expect(taskRoleLabel(role)).toBe(english);
    expect(taskRoleLabel(role, 'ar')).toBe(arabic);
  });

  it('pre-picks the matching task role for the three 144564a roles', () => {
    expect(suggestTaskRole({ roles: ['SUPPORTER'] })).toBe('SUPPORTER');
    expect(suggestTaskRole({ roles: ['MARKETING_MANAGER', 'ART_DIRECTOR'] })).toBe('MARKETING_MANAGER');
    expect(suggestTaskRole({ roles: ['SOFTWARE_DEVELOPER'] })).toBe('SOFTWARE_DEVELOPER');
  });

  it('name the video roles as the backend guide does, in English and Arabic', () => {
    expect(taskRoleLabel('VIDEO_EDITOR')).toBe('Video Editor');
    expect(taskRoleLabel('VIDEOGRAPHER')).toBe('Videographer');
    expect(taskRoleLabel('VIDEO_EDITOR', 'ar')).toBe('محرر فيديو');
    expect(taskRoleLabel('VIDEOGRAPHER', 'ar')).toBe('مصوّر فيديو');
    expect(taskRolesLabel(['VIDEOGRAPHER', 'VIDEO_EDITOR'])).toBe('Videographer and Video Editor');
    expect(taskRolesLabel(['VIDEOGRAPHER', 'VIDEO_EDITOR'], 'ar')).toBe('مصوّر فيديو ومحرر فيديو');
  });

  it('read in one language at a time', () => {
    expect(taskRoleLabel('CONTENT_CREATOR')).toBe('Content Creator');
    expect(taskRoleLabel('CONTENT_CREATOR', 'ar')).toBe('صانع المحتوى');
    expect(taskRoleLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  });

  it('name two roles the way the notification does', () => {
    expect(taskRolesLabel(['ART_DIRECTOR', 'DESIGNER'])).toBe('Art Director and Designer');
    expect(taskRolesLabel(['DESIGNER'])).toBe('Designer');
  });
});

describe('suggestTaskRole', () => {
  it('pre-picks the first company role that is also a task role', () => {
    expect(suggestTaskRole({ roles: ['DESIGNER', 'COPYWRITER'] })).toBe('DESIGNER');
    expect(suggestTaskRole({ roles: ['CLIENT_OWNER'] })).toBeUndefined();
  });

  it('pre-picks the matching video role for a Video Editor or Videographer on the client', () => {
    expect(suggestTaskRole({ roles: ['VIDEO_EDITOR'] })).toBe('VIDEO_EDITOR');
    expect(suggestTaskRole({ roles: ['VIDEOGRAPHER', 'VIDEO_EDITOR'] })).toBe('VIDEOGRAPHER');
    expect(suggestTaskRole({ roles: ['VIDEOGRAPHER', 'VIDEO_EDITOR'] }, new Set(['VIDEOGRAPHER']))).toBe('VIDEO_EDITOR');
  });

  it('skips a role the person already plays on the task', () => {
    expect(suggestTaskRole({ roles: ['DESIGNER', 'COPYWRITER'] }, new Set(['DESIGNER']))).toBe('COPYWRITER');
  });
});

describe('sortAssignees', () => {
  it('puts the lead first, then orders by role and name — the API does not', () => {
    const rows = [row('sara', 'CONTENT_CREATOR'), row('jessika', 'ACCOUNT_MANAGER'), row('yasin', 'DESIGNER')];
    expect(sortAssignees(rows, 'yasin').map((item) => item.userId)).toEqual(['yasin', 'jessika', 'sara']);
    expect(sortAssignees(rows).map((item) => item.userId)).toEqual(['jessika', 'yasin', 'sara']);
  });
});

describe('list rules', () => {
  it('flags the same person in the same role twice, not the same person in two roles', () => {
    expect(duplicateAssigneeIndexes([
      { userId: 'amr', role: 'ART_DIRECTOR' },
      { userId: 'amr', role: 'DESIGNER' },
      { userId: 'amr', role: 'DESIGNER' },
      { userId: '', role: '' },
    ])).toEqual([2]);
  });

  it('compares lists regardless of order', () => {
    const a = [{ userId: 'u1', role: 'DESIGNER' as const }, { userId: 'u2', role: 'COPYWRITER' as const }];
    expect(sameAssignees(a, [...a].reverse())).toBe(true);
    expect(sameAssignees(a, [a[0]])).toBe(false);
  });

  it('counts the lead and everybody on the list as on the task', () => {
    const task = { assignedToId: 'jessika', assignees: [row('yasin', 'DESIGNER')] };
    expect(isOnTask(task, 'jessika')).toBe(true);
    expect(isOnTask(task, 'yasin')).toBe(true);
    expect(isOnTask(task, 'omar')).toBe(false);
    expect(isOnTask(task, null)).toBe(false);
  });
});

describe('readAssigneeChanges', () => {
  it('reads ASSIGNEES_CHANGED metadata and drops malformed entries', () => {
    expect(readAssigneeChanges({
      added: [{ userId: 'omar', role: 'ART_DIRECTOR' }, { nope: true }],
      removed: [{ userId: 'sara', role: 'CONTENT_CREATOR' }],
    })).toEqual({
      added: [{ userId: 'omar', role: 'ART_DIRECTOR' }],
      removed: [{ userId: 'sara', role: 'CONTENT_CREATOR' }],
    });
    expect(readAssigneeChanges(undefined)).toEqual({ added: [], removed: [] });
  });
});

describe('suggestTaskRole — before the API takes the new roles', () => {
  it('pre-picks only a role the dropdown offers, skipping one from a release this build has not been told about', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_VIDEO_ROLES', '');
    vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', '');
    const off = await import('./taskAssignees');
    expect(off.suggestTaskRole({ roles: ['VIDEO_EDITOR', 'DESIGNER'] })).toBe('DESIGNER');
    expect(off.suggestTaskRole({ roles: ['SUPPORTER', 'ACCOUNT_MANAGER'] })).toBe('ACCOUNT_MANAGER');
    expect(off.suggestTaskRole({ roles: ['SOFTWARE_DEVELOPER'] })).toBeUndefined();
    // Labels never depend on the switch: a role the API sends is always named.
    expect(off.taskRoleLabel('SOFTWARE_DEVELOPER')).toBe('Software Developer');
    vi.stubEnv('VITE_VIDEO_ROLES', 'true');
    vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', 'true');
    vi.resetModules();
  });
});
