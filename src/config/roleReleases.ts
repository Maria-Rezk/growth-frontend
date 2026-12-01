import { CompanyMembershipRole } from '@/types/domain';

/*
  Which roles this build may OFFER — put in a picker and so send to the API.

  The five roles of 30 Nov 2026 arrive in two backend releases, each with a
  migration that adds them to the Postgres enums for memberships,
  invitations and task assignees. An API that has not run the migration
  refuses them: 400 on members and tasks, a 500 on invitations (its body is
  not validated). So each release is switched on per environment, once its
  API is confirmed on that commit:

    VITE_VIDEO_ROLES=true                  backend 5b962b8 — Video Editor, Videographer
    VITE_SUPPORT_MARKETING_DEV_ROLES=true  backend 144564a — Supporter, Marketing Manager, Software Developer

  Unset or anything but "true" is off. Only offering is gated. A role the API
  sends back (on a membership, a task, the matrix) is proof it accepts it:
  it is always shown, labelled, kept when a form is saved, and given its
  permissions — gating that would hide what somebody can do, or drop a role
  on save.
*/

export const ROLE_RELEASES = {
  video: {
    roles: [CompanyMembershipRole.VIDEO_EDITOR, CompanyMembershipRole.VIDEOGRAPHER],
    backend: '5b962b8',
    migration: '1790600000000-AddVideoRoles',
    env: 'VITE_VIDEO_ROLES',
  },
  supportMarketingDev: {
    roles: [CompanyMembershipRole.SUPPORTER, CompanyMembershipRole.MARKETING_MANAGER, CompanyMembershipRole.SOFTWARE_DEVELOPER],
    backend: '144564a',
    migration: '1790700000000-AddSupportMarketingDeveloperRoles',
    env: 'VITE_SUPPORT_MARKETING_DEV_ROLES',
  },
} as const;

export type RoleRelease = keyof typeof ROLE_RELEASES;
export type RoleAvailability = Record<RoleRelease, boolean>;

/** What this build was told about its API. */
export const ROLE_AVAILABILITY: RoleAvailability = {
  video: import.meta.env.VITE_VIDEO_ROLES === 'true',
  supportMarketingDev: import.meta.env.VITE_SUPPORT_MARKETING_DEV_ROLES === 'true',
};

/** The release a role arrived in, or null for a role every API has. */
export function roleRelease(role: string): RoleRelease | null {
  for (const [release, { roles }] of Object.entries(ROLE_RELEASES) as Array<[RoleRelease, (typeof ROLE_RELEASES)[RoleRelease]]>) {
    if ((roles as readonly string[]).includes(role)) return release;
  }
  return null;
}

/** May this build put `role` in a picker? Company and task roles share their values, so either kind works. */
export function canOfferRole(role: string, availability: RoleAvailability = ROLE_AVAILABILITY): boolean {
  const release = roleRelease(role);
  return release === null || availability[release];
}

/**
 * `roles` as a picker should list them: the ones this build may offer, plus
 * any in `held` — already on the record, so already accepted by this API,
 * and never to be dropped by saving the form.
 */
export function offeredRoles<T extends string>(roles: readonly T[], held: readonly string[] = [], availability: RoleAvailability = ROLE_AVAILABILITY): T[] {
  return roles.filter((role) => canOfferRole(role, availability) || held.includes(role));
}
