import { CompanyMembershipRole, type AttachmentEntityType, type SessionMembership } from '@/types/domain';
import { CLIENT_SIDE_ROLES, membershipRoles } from '@/utils/roles';

/*
  Who holds each permission is named below by the original roles. Read
  "Account Manager" as Account Manager or Supporter, and "Art Director" as
  Art Director or Marketing Manager: the API gives each pair the same rights
  (backend 144564a), and so does ROLE_PERMISSIONS.
*/
export type Permission =
  /** Create and edit a post. Account Manager and Social Media Manager. */
  | 'posts:create'
  | 'posts:edit'
  /** Read a post's signed approval trail. Account Manager and Social Media Manager. */
  | 'posts:history'
  | 'posts:submit'
  | 'posts:approve'
  | 'posts:publish'
  /**
   * Write a comment on a post. Mirrors the API's `POST …/posts/:id/comments`:
   * every role except Sales Agent and Software Developer, who may read posts
   * and their comments but not add to them.
   */
  | 'posts:comment'
  | 'assets:upload'
  | 'leads:manage'
  /** Status changes and comments: every internal role. */
  | 'tasks:manage'
  /** Create a task, reassign it, set its stage. Account Manager, Social Media Manager and Art Director. */
  | 'tasks:edit'
  /** Create and manage campaigns and what is attached to them. Account Manager and Social Media Manager. */
  | 'campaigns:manage'
  /** Name or change who approves a task. Account Manager and Social Media Manager. */
  | 'tasks:approver'
  /**
   * Cancel any task on the client, steps included. PO-02 (approved 3 Dec 2026):
   * the assigners — Account Manager, Supporter, Social Media Manager, Art
   * Director, Marketing Manager — and platform admins. A task's own creator may
   * cancel it too (see `canCancelTask`). Server-side guard: BE-04. Offering
   * Cancel only to these is guidance, not the authorization.
   */
  | 'tasks:cancel'
  | 'members:manage'
  /**
   * Change somebody's roles or suspend them. Platform admins only: granted to no
   * company role, so only the admin bypass passes it. An Account Manager removes
   * a member instead (`members:manage`).
   */
  | 'members:administer'
  /** The responsibility matrix and its areas. Account Manager only. */
  | 'responsibilities:manage'
  /** Edit a content plan. Account Manager and Social Media Manager. */
  | 'plans:manage'
  /** The deliverable files on a post. AM, Designer, Social Media Manager. */
  | 'postAssets:manage'
  /** Automation rules and their run history. Account Manager only. */
  | 'automations:manage'
  /** The live reports overview. Account Manager and Client Owner. */
  | 'reports:view'
  /** The list of generated reports and each report's detail. Account Manager only. */
  | 'reports:list'
  /** Generate a monthly report. Account Manager only. */
  | 'reports:generate'
  /** Mint, rotate or revoke a report's public link. Account Manager only. */
  | 'reports:share'
  /**
   * Edit the brand profile. PRODUCT POLICY, not an API rule: the API lets any
   * member of the client write it. Kept to Account Managers until the product
   * owner decides otherwise; viewing is open to every member.
   */
  | 'brand:edit'
  /**
   * Run AI generation and apply results. PRODUCT POLICY, not an API rule: the
   * API lets any member of the client. Kept to the roles that author content.
   */
  | 'ai:generate';

/*
  One list per kind of access, so a role the backend defines as "the same
  as" another shares that role's list and cannot drift from it (144564a).
*/
const ACCOUNT_MANAGER_PERMISSIONS: readonly Permission[] = [
  'posts:create',
  'posts:edit',
  'posts:history',
  'posts:submit',
  'posts:approve',
  'posts:publish',
  'posts:comment',
  'assets:upload',
  'leads:manage',
  'tasks:manage',
  'tasks:edit',
  'campaigns:manage',
  'tasks:approver',
  'tasks:cancel',
  'members:manage',
  'responsibilities:manage',
  'plans:manage',
  'postAssets:manage',
  'automations:manage',
  'ai:generate',
  'reports:view',
  'reports:list',
  'reports:generate',
  'reports:share',
  'brand:edit',
];
const DESIGNER_PERMISSIONS: readonly Permission[] = ['posts:comment', 'assets:upload', 'postAssets:manage', 'tasks:manage'];
const ART_DIRECTOR_PERMISSIONS: readonly Permission[] = [...DESIGNER_PERMISSIONS, 'tasks:edit', 'tasks:approver', 'tasks:cancel'];

const ROLE_PERMISSIONS: Record<CompanyMembershipRole, readonly Permission[]> = {
  [CompanyMembershipRole.ACCOUNT_MANAGER]: ACCOUNT_MANAGER_PERMISSIONS,
  // Supporter: exactly an Account Manager (backend 144564a lists it beside every ACCOUNT_MANAGER).
  [CompanyMembershipRole.SUPPORTER]: ACCOUNT_MANAGER_PERMISSIONS,
  [CompanyMembershipRole.SOCIAL_MEDIA_MANAGER]: [
    'posts:create',
    'posts:edit',
    'posts:history',
    'posts:submit',
    'posts:publish',
    'posts:comment',
    'assets:upload',
    'plans:manage',
    'postAssets:manage',
    'tasks:manage',
    'tasks:edit',
    'campaigns:manage',
    'tasks:approver',
    'tasks:cancel',
    'ai:generate',
  ],
  /*
    `assets:upload` (the file upload itself) is every internal role. Client
    roles read attachments on posts; they never add them. Which parent a file
    may then be attached to is narrower — see `canAddAttachment`.
  */
  [CompanyMembershipRole.COPYWRITER]: ['posts:comment', 'assets:upload', 'tasks:manage', 'ai:generate'],
  [CompanyMembershipRole.DESIGNER]: DESIGNER_PERMISSIONS,
  // A Designer who also hands design work out: creates and assigns tasks.
  // TASK_ASSIGN_ROLES in the API includes ART_DIRECTOR: create, assign and re-route (approver) tasks.
  [CompanyMembershipRole.ART_DIRECTOR]: ART_DIRECTOR_PERMISSIONS,
  // Marketing Manager: exactly an Art Director (backend 144564a lists it beside every ART_DIRECTOR).
  [CompanyMembershipRole.MARKETING_MANAGER]: ART_DIRECTOR_PERMISSIONS,
  // Backend 5b962b8 adds both wherever DESIGNER is listed — exactly a Designer's access, nothing more:
  // no task create/assign, no members list, no campaign, member or responsibility management.
  [CompanyMembershipRole.VIDEO_EDITOR]: DESIGNER_PERMISSIONS,
  [CompanyMembershipRole.VIDEOGRAPHER]: DESIGNER_PERMISSIONS,
  /*
    Software Developer (backend 144564a): internal staff on tasks and files —
    works on tasks, uploads, attaches to tasks; sees campaigns and the matrix.
    Not: create or assign tasks, the members list, post comments, post
    attachments or assets. No `ai:generate` either: neither guide grants it,
    and it is product policy for the roles that author content.
  */
  [CompanyMembershipRole.SOFTWARE_DEVELOPER]: ['assets:upload', 'tasks:manage'],
  [CompanyMembershipRole.CLIENT_OWNER]: ['posts:approve', 'posts:comment', 'reports:view'],
  [CompanyMembershipRole.CLIENT_REVIEWER]: ['posts:approve', 'posts:comment'],
  [CompanyMembershipRole.SALES_AGENT]: ['leads:manage', 'assets:upload', 'tasks:manage'],
};

const R = CompanyMembershipRole;

/** The roles that edit each parent, which are the roles that may attach to it. */
const ATTACH_ROLES: Record<AttachmentEntityType, CompanyMembershipRole[] | 'ANY_INTERNAL'> = {
  TASK: 'ANY_INTERNAL',
  /*
    As the API's attachments.controller has them at 144564a. TASK is every
    internal role, Software Developer included. Lead, campaign and brand-profile
    attachments are narrower in the code than in the guides for the video roles
    and the Software Developer: they can read these, not add to them (see
    docs/backend-handoff-link-paths-and-video-roles.md).
  */
  POST: [R.ACCOUNT_MANAGER, R.SUPPORTER, R.SOCIAL_MEDIA_MANAGER, R.DESIGNER, R.ART_DIRECTOR, R.MARKETING_MANAGER, R.VIDEO_EDITOR, R.VIDEOGRAPHER, R.COPYWRITER],
  LEAD: [R.ACCOUNT_MANAGER, R.SUPPORTER, R.SALES_AGENT],
  CAMPAIGN: [R.ACCOUNT_MANAGER, R.SUPPORTER, R.SOCIAL_MEDIA_MANAGER],
  BRAND_PROFILE: [R.ACCOUNT_MANAGER, R.SUPPORTER, R.DESIGNER, R.ART_DIRECTOR, R.MARKETING_MANAGER, R.VIDEO_EDITOR, R.VIDEOGRAPHER],
};

/** Mirrors the API's add rule. Platform admins may attach anywhere. */
export function canAddAttachment(roles: CompanyMembershipRole[], entityType: AttachmentEntityType, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  const allowed = ATTACH_ROLES[entityType];
  if (allowed === 'ANY_INTERNAL') return roles.some((role) => !CLIENT_SIDE_ROLES.includes(role));
  return roles.some((role) => allowed.includes(role));
}

/** Mirrors the API's delete rule: whoever attached it, an Account Manager or Supporter on the client, or a platform admin. */
export function canRemoveAttachment(roles: CompanyMembershipRole[], uploadedById: string, userId: string | null, isAdmin: boolean): boolean {
  return isAdmin || (userId !== null && uploadedById === userId) || roles.includes(R.ACCOUNT_MANAGER) || roles.includes(R.SUPPORTER);
}

/**
 * Any role wins: the check passes if at least one held role allows it, matching
 * how the API decides. Somebody who is Designer and Account Manager can do
 * everything either role can.
 */
export function hasPermission(roles: CompanyMembershipRole[] | undefined, permission: Permission): boolean {
  if (!roles?.length) return false;
  return roles.some((role) => ROLE_PERMISSIONS[role]?.includes(permission) ?? false);
}

/** Every role the signed-in user holds on `companyId`, via their ACTIVE membership. None when they have no membership there. */
export function getActiveRoles(memberships: readonly SessionMembership[] | undefined, companyId: string | null): CompanyMembershipRole[] {
  if (!companyId) return [];
  const membership = memberships?.find((item) => item.companyId === companyId && item.status === 'ACTIVE');
  return membershipRoles(membership);
}

export function roleLabel(role?: CompanyMembershipRole): string {
  if (!role) return 'No active role';
  return role
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
