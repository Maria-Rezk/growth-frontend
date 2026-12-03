import { describe, expect, it } from 'vitest';
import { CompanyMembershipRole, type AttachmentEntityType } from '@/types/domain';
import { canAddAttachment, canRemoveAttachment, hasPermission, type Permission } from './permissions';

/*
  The matrix as a table, so a change to who-may-do-what is a visible diff
  here rather than a surprise in a RoleGate somewhere. Rows are permissions,
  columns are roles; ✓ means granted.
*/
const R = CompanyMembershipRole;
const ROLES = [R.ACCOUNT_MANAGER, R.SOCIAL_MEDIA_MANAGER, R.COPYWRITER, R.DESIGNER, R.CLIENT_OWNER, R.CLIENT_REVIEWER, R.SALES_AGENT] as const;

const MATRIX: Record<Permission, string> = {
  //                AM  SMM CW  DES CO  CR  SA
  'posts:create':   '✓   ✓   .   .   .   .   .',
  'posts:edit':     '✓   ✓   .   .   .   .   .',
  'posts:history':  '✓   ✓   .   .   .   .   .',
  'posts:submit':   '✓   ✓   .   .   .   .   .',
  'posts:approve':  '✓   .   .   .   ✓   ✓   .',
  'posts:publish':  '✓   ✓   .   .   .   .   .',
  'posts:comment':  '✓   ✓   ✓   ✓   ✓   ✓   .',
  'assets:upload':'✓   ✓   ✓   ✓   .   .   ✓',
  'leads:manage':   '✓   .   .   .   .   .   ✓',
  'tasks:manage':   '✓   ✓   ✓   ✓   .   .   ✓',
  'tasks:approver': '✓   ✓   .   .   .   .   .',
  'tasks:edit':     '✓   ✓   .   .   .   .   .',
  // PO-02: the assigners cancel (plus the task's creator and admins, outside the matrix).
  'tasks:cancel':   '✓   ✓   .   .   .   .   .',
  'campaigns:manage': '✓   ✓   .   .   .   .   .',
  'members:manage': '✓   .   .   .   .   .   .',
  'members:administer': '.   .   .   .   .   .   .',
  'responsibilities:manage': '✓   .   .   .   .   .   .',
  'plans:manage':   '✓   ✓   .   .   .   .   .',
  'postAssets:manage': '✓   ✓   .   ✓   .   .   .',
  'automations:manage': '✓   .   .   .   .   .   .',
  'reports:view':   '✓   .   .   .   ✓   .   .',
  'reports:list':   '✓   .   .   .   .   .   .',
  'reports:generate': '✓   .   .   .   .   .   .',
  'reports:share':  '✓   .   .   .   .   .   .',
  'ai:generate':    '✓   ✓   ✓   .   .   .   .',
  'brand:edit':     '✓   .   .   .   .   .   .',
};

describe('permission matrix', () => {
  (Object.entries(MATRIX) as Array<[Permission, string]>).forEach(([permission, row]) => {
    const cells = row.trim().split(/\s+/);
    it(`${permission}: ${row.trim()}`, () => {
      ROLES.forEach((role, index) => {
        expect(hasPermission([role], permission), `${role} → ${permission}`).toBe(cells[index] === '✓');
      });
    });
  });

  it('client-side roles never manage internal work', () => {
    [R.CLIENT_OWNER, R.CLIENT_REVIEWER].forEach((role) => {
      expect(hasPermission([role], 'tasks:manage')).toBe(false);
      expect(hasPermission([role], 'posts:create')).toBe(false);
      expect(hasPermission([role], 'members:manage')).toBe(false);
    });
  });

  it('attachment add rules follow the roles that edit each parent', () => {
    const table: Record<AttachmentEntityType, string> = {
      //               AM  SMM CW  DES CO  CR  SA
      TASK:          '✓   ✓   ✓   ✓   .   .   ✓',
      POST:          '✓   ✓   ✓   ✓   .   .   .',
      LEAD:          '✓   .   .   .   .   .   ✓',
      CAMPAIGN:      '✓   ✓   .   .   .   .   .',
      BRAND_PROFILE: '✓   .   .   ✓   .   .   .',
    };
    (Object.entries(table) as Array<[AttachmentEntityType, string]>).forEach(([entityType, row]) => {
      const cells = row.trim().split(/\s+/);
      ROLES.forEach((role, index) => {
        expect(canAddAttachment([role], entityType, false), `${role} → ${entityType}`).toBe(cells[index] === '✓');
      });
      expect(canAddAttachment([R.CLIENT_OWNER], entityType, true)).toBe(true);
    });
  });

  it('removal: the uploader, an Account Manager, or an admin', () => {
    expect(canRemoveAttachment([R.DESIGNER], 'u1', 'u1', false)).toBe(true);
    expect(canRemoveAttachment([R.DESIGNER], 'u1', 'u2', false)).toBe(false);
    expect(canRemoveAttachment([R.ACCOUNT_MANAGER], 'u1', 'u2', false)).toBe(true);
    expect(canRemoveAttachment([], 'u1', 'u2', true)).toBe(true);
  });

  it('only the Account Manager and Social Media Manager re-route an approver', () => {
    ROLES.forEach((role) => {
      expect(hasPermission([role], 'tasks:approver')).toBe(role === R.ACCOUNT_MANAGER || role === R.SOCIAL_MEDIA_MANAGER);
    });
  });
});

describe('VIDEO_EDITOR and VIDEOGRAPHER (backend 5b962b8: exactly a Designer)', () => {
  const ALL_PERMISSIONS = Object.keys(MATRIX) as Permission[];
  const ENTITIES: AttachmentEntityType[] = ['TASK', 'POST', 'LEAD', 'CAMPAIGN', 'BRAND_PROFILE'];

  for (const role of [R.VIDEO_EDITOR, R.VIDEOGRAPHER]) {
    it(`${role} has every permission a Designer has, and no other`, () => {
      for (const permission of ALL_PERMISSIONS) {
        expect(hasPermission([role], permission), permission).toBe(hasPermission([R.DESIGNER], permission));
      }
    });

    it(`${role} attaches where a Designer does: tasks, posts and the brand profile, not leads or campaigns`, () => {
      for (const entity of ENTITIES) {
        expect(canAddAttachment([role], entity, false), entity).toBe(canAddAttachment([R.DESIGNER], entity, false));
      }
      expect(canAddAttachment([role], 'TASK', false)).toBe(true);
      expect(canAddAttachment([role], 'POST', false)).toBe(true);
      expect(canAddAttachment([role], 'BRAND_PROFILE', false)).toBe(true);
      expect(canAddAttachment([role], 'LEAD', false)).toBe(false);
      expect(canAddAttachment([role], 'CAMPAIGN', false)).toBe(false);
    });

    it(`${role} cannot create or assign tasks, read the members list or manage campaigns, members or responsibility areas`, () => {
      for (const permission of ['tasks:edit', 'tasks:approver', 'members:manage', 'members:administer', 'campaigns:manage', 'responsibilities:manage'] as const) {
        expect(hasPermission([role], permission), permission).toBe(false);
      }
    });

    it(`${role} removes only what they attached themselves`, () => {
      expect(canRemoveAttachment([role], 'u1', 'u1', false)).toBe(true);
      expect(canRemoveAttachment([role], 'u1', 'u2', false)).toBe(false);
    });
  }
});

describe('SUPPORTER, MARKETING_MANAGER, SOFTWARE_DEVELOPER (backend 144564a)', () => {
  const ALL_PERMISSIONS = Object.keys(MATRIX) as Permission[];
  const ENTITIES: AttachmentEntityType[] = ['TASK', 'POST', 'LEAD', 'CAMPAIGN', 'BRAND_PROFILE'];
  const holds = (role: CompanyMembershipRole) => ALL_PERMISSIONS.filter((permission) => hasPermission([role], permission));

  it('every company role has a permission entry — a new API role cannot fall through silently', () => {
    for (const role of Object.values(R)) {
      if (role === R.CLIENT_OWNER || role === R.CLIENT_REVIEWER) continue;
      expect(holds(role).length, role).toBeGreaterThan(0);
    }
  });

  it('SUPPORTER holds exactly what an Account Manager holds', () => {
    expect(holds(R.SUPPORTER)).toEqual(holds(R.ACCOUNT_MANAGER));
    expect(holds(R.SUPPORTER)).toEqual(expect.arrayContaining([
      'tasks:edit', 'tasks:approver', 'members:manage', 'leads:manage', 'reports:list', 'reports:generate',
      'automations:manage', 'responsibilities:manage', 'posts:create', 'posts:submit', 'plans:manage',
    ]));
  });

  it('SUPPORTER attaches and removes like an Account Manager, including files other people attached', () => {
    for (const entity of ENTITIES) {
      expect(canAddAttachment([R.SUPPORTER], entity, false), entity).toBe(canAddAttachment([R.ACCOUNT_MANAGER], entity, false));
    }
    expect(canRemoveAttachment([R.SUPPORTER], 'someone-else', 'me', false)).toBe(true);
  });

  it('MARKETING_MANAGER holds exactly what an Art Director holds', () => {
    expect(holds(R.MARKETING_MANAGER)).toEqual(holds(R.ART_DIRECTOR));
    for (const entity of ENTITIES) {
      expect(canAddAttachment([R.MARKETING_MANAGER], entity, false), entity).toBe(canAddAttachment([R.ART_DIRECTOR], entity, false));
    }
  });

  it('MARKETING_MANAGER creates and assigns tasks and comments on posts, but manages no areas, automations, members or reports', () => {
    for (const permission of ['tasks:edit', 'tasks:approver', 'postAssets:manage', 'posts:comment'] as const) {
      expect(hasPermission([R.MARKETING_MANAGER], permission), permission).toBe(true);
    }
    for (const permission of ['responsibilities:manage', 'automations:manage', 'members:manage', 'reports:list', 'reports:generate'] as const) {
      expect(hasPermission([R.MARKETING_MANAGER], permission), permission).toBe(false);
    }
    expect(canRemoveAttachment([R.MARKETING_MANAGER], 'someone-else', 'me', false)).toBe(false);
  });

  it('SOFTWARE_DEVELOPER works on tasks and uploads files — nothing else', () => {
    expect(holds(R.SOFTWARE_DEVELOPER)).toEqual(['assets:upload', 'tasks:manage']);
  });

  it('SOFTWARE_DEVELOPER cannot create or assign tasks, read the members list, comment on posts or add post files', () => {
    for (const permission of ['tasks:edit', 'tasks:approver', 'members:manage', 'posts:comment', 'postAssets:manage', 'ai:generate'] as const) {
      expect(hasPermission([R.SOFTWARE_DEVELOPER], permission), permission).toBe(false);
    }
  });

  it('SOFTWARE_DEVELOPER attaches to tasks only, as the API code has it at 144564a', () => {
    expect(canAddAttachment([R.SOFTWARE_DEVELOPER], 'TASK', false)).toBe(true);
    for (const entity of ['POST', 'LEAD', 'CAMPAIGN', 'BRAND_PROFILE'] as const) {
      expect(canAddAttachment([R.SOFTWARE_DEVELOPER], entity, false), entity).toBe(false);
    }
    expect(canRemoveAttachment([R.SOFTWARE_DEVELOPER], 'me', 'me', false)).toBe(true);
    expect(canRemoveAttachment([R.SOFTWARE_DEVELOPER], 'someone-else', 'me', false)).toBe(false);
  });

  it('a second role adds to the first: a Software Developer who is also a Supporter has everything', () => {
    expect(hasPermission([R.SOFTWARE_DEVELOPER, R.SUPPORTER], 'members:manage')).toBe(true);
    expect(hasPermission([R.SOFTWARE_DEVELOPER, R.SUPPORTER], 'posts:comment')).toBe(true);
  });
});

describe('ART_DIRECTOR (backend: TASK_ASSIGN_ROLES and design roles)', () => {
  it('can do what a Designer does, plus create, assign and re-route tasks', () => {
    for (const permission of ['postAssets:manage', 'tasks:manage', 'tasks:edit', 'tasks:approver'] as const) {
      expect(hasPermission([R.ART_DIRECTOR], permission)).toBe(true);
    }
  });

  it('cannot do what the backend reserves for others', () => {
    for (const permission of ['posts:create', 'posts:approve', 'campaigns:manage', 'responsibilities:manage', 'members:manage'] as const) {
      expect(hasPermission([R.ART_DIRECTOR], permission)).toBe(false);
    }
  });
});

