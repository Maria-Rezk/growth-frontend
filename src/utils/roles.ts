import { CompanyMembershipRole } from '@/types/domain';

/** The shape both `Membership` and an employee's client entry share. */
interface RoleBearing {
  roles?: CompanyMembershipRole[];
  /** Nullable because the responsibility matrix sends `null` for no role. */
  role?: CompanyMembershipRole | null;
}

/**
 * Every role a membership carries.
 *
 * The API returns `roles` and a deprecated `role` that always equals
 * `roles[0]`. Reading through here rather than either field directly means a
 * response from before `roles` shipped — or demo data, or a cached payload —
 * still yields a usable list instead of an empty one.
 */
export function membershipRoles(membership: RoleBearing | null | undefined): CompanyMembershipRole[] {
  if (!membership) return [];
  if (membership.roles?.length) return membership.roles;
  return membership.role ? [membership.role] : [];
}

/** "Designer · Copywriter" — every role, in the order the API returned them. */
export function rolesLabel(membership: RoleBearing | null | undefined): string {
  const roles = membershipRoles(membership);
  if (!roles.length) return '—';
  return roles.map(humanizeRole).join(' · ');
}

/** `SOCIAL_MEDIA_MANAGER` → `Social media manager`. */
export function humanizeRole(role: CompanyMembershipRole): string {
  const spaced = role.toLowerCase().split('_').join(' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Roles held by the agency's own staff, and the two that belong to the
 * client's own people.
 *
 * Split because mixing "our team" and "their people" in one picker makes it
 * easy to hand an external reviewer an internal role by accident.
 */
export const AGENCY_ROLES: CompanyMembershipRole[] = [
  CompanyMembershipRole.ACCOUNT_MANAGER,
  CompanyMembershipRole.SUPPORTER,
  CompanyMembershipRole.COPYWRITER,
  CompanyMembershipRole.DESIGNER,
  CompanyMembershipRole.ART_DIRECTOR,
  CompanyMembershipRole.MARKETING_MANAGER,
  CompanyMembershipRole.VIDEO_EDITOR,
  CompanyMembershipRole.VIDEOGRAPHER,
  CompanyMembershipRole.SOFTWARE_DEVELOPER,
  CompanyMembershipRole.SOCIAL_MEDIA_MANAGER,
  CompanyMembershipRole.SALES_AGENT,
];

/** Arabic names, for the pickers that show a role beside its English label. Roles without one show English only. */
export const ROLE_LABELS_AR: Partial<Record<CompanyMembershipRole, string>> = {
  [CompanyMembershipRole.SUPPORTER]: 'داعم',
  [CompanyMembershipRole.ART_DIRECTOR]: 'المدير الفني',
  [CompanyMembershipRole.MARKETING_MANAGER]: 'مدير التسويق',
  [CompanyMembershipRole.VIDEO_EDITOR]: 'محرر فيديو',
  [CompanyMembershipRole.VIDEOGRAPHER]: 'مصوّر فيديو',
  [CompanyMembershipRole.SOFTWARE_DEVELOPER]: 'مطوّر برمجيات',
};

export const CLIENT_SIDE_ROLES: CompanyMembershipRole[] = [
  CompanyMembershipRole.CLIENT_OWNER,
  CompanyMembershipRole.CLIENT_REVIEWER,
];

/**
 * True when every role somebody holds on a client is a client-side one.
 *
 * This is the switch for the client portal: a Client Owner or Reviewer sees
 * their brand's content, plans and reports and nothing of the agency's back
 * office. Somebody who is also Designer on the same client is staff, and
 * gets the full app. No roles at all is not a client — it is "not set up".
 */
export function isClientSideOnly(roles: CompanyMembershipRole[]): boolean {
  return roles.length > 0 && roles.every((role) => CLIENT_SIDE_ROLES.includes(role));
}

/** The roles that run a client day to day. Supporter is exactly an Account Manager (backend 144564a). */
export const CLIENT_MANAGER_ROLES: CompanyMembershipRole[] = [
  CompanyMembershipRole.ACCOUNT_MANAGER,
  CompanyMembershipRole.SUPPORTER,
];

interface MemberLike extends RoleBearing {
  id: string;
  status?: string | null;
}

function managesClient(member: MemberLike): boolean {
  return member.status === 'ACTIVE' && membershipRoles(member).some((role) => CLIENT_MANAGER_ROLES.includes(role));
}

/**
 * PO-03 (approved 3 Dec 2026): a client must keep at least one active Account
 * Manager or Supporter. True when `member` is the only one left, so removing
 * or suspending them would leave the client with nobody to run it.
 *
 * Server-side guard: BE-05. The UI only stops offering the action; a 409 from
 * the API is shown as returned.
 */
export function isLastActiveManager(member: MemberLike, members: readonly MemberLike[]): boolean {
  if (!managesClient(member)) return false;
  return !members.some((other) => other.id !== member.id && managesClient(other));
}

/** Why the last manager cannot be removed — one sentence, shown beside the missing action. */
export const LAST_MANAGER_REASON = 'The only active Account Manager or Supporter on this client. Assign another one first.';
