import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompanyMembershipRole as R, TaskAssigneeRole } from '@/types/domain';
import { ROLE_AVAILABILITY, ROLE_RELEASES, canOfferRole, offeredRoles, roleRelease, type RoleAvailability } from './roleReleases';

const NONE: RoleAvailability = { video: false, supportMarketingDev: false };
const VIDEO_ONLY: RoleAvailability = { video: true, supportMarketingDev: false };
const BOTH: RoleAvailability = { video: true, supportMarketingDev: true };

const FIVE = [R.VIDEO_EDITOR, R.VIDEOGRAPHER, R.SUPPORTER, R.MARKETING_MANAGER, R.SOFTWARE_DEVELOPER];
const ORIGINAL = [R.ACCOUNT_MANAGER, R.COPYWRITER, R.DESIGNER, R.ART_DIRECTOR, R.SOCIAL_MEDIA_MANAGER, R.CLIENT_OWNER, R.CLIENT_REVIEWER, R.SALES_AGENT];

describe('role releases', () => {
  it('tie each new role to the backend commit and migration that brings it', () => {
    expect(ROLE_RELEASES.video).toMatchObject({ backend: '5b962b8', migration: '1790600000000-AddVideoRoles', roles: [R.VIDEO_EDITOR, R.VIDEOGRAPHER] });
    expect(ROLE_RELEASES.supportMarketingDev).toMatchObject({
      backend: '144564a',
      migration: '1790700000000-AddSupportMarketingDeveloperRoles',
      roles: [R.SUPPORTER, R.MARKETING_MANAGER, R.SOFTWARE_DEVELOPER],
    });
    expect(FIVE.map(roleRelease)).toEqual(['video', 'video', 'supportMarketingDev', 'supportMarketingDev', 'supportMarketingDev']);
  });

  it('leave every role an older API already has alone', () => {
    for (const role of ORIGINAL) {
      expect(roleRelease(role), role).toBeNull();
      expect(canOfferRole(role, NONE), role).toBe(true);
    }
    expect(canOfferRole(TaskAssigneeRole.CONTENT_CREATOR, NONE)).toBe(true);
  });

  it('are off in this test run, where neither variable is set — the production default', () => {
    expect(ROLE_AVAILABILITY).toEqual(NONE);
    for (const role of FIVE) expect(canOfferRole(role), role).toBe(false);
  });

  it('switch on one release at a time', () => {
    expect(canOfferRole(R.VIDEO_EDITOR, VIDEO_ONLY)).toBe(true);
    expect(canOfferRole(R.SUPPORTER, VIDEO_ONLY)).toBe(false);
    for (const role of FIVE) expect(canOfferRole(role, BOTH), role).toBe(true);
  });
});

describe('offeredRoles', () => {
  it('drops the roles of a release that is off', () => {
    expect(offeredRoles([R.ACCOUNT_MANAGER, R.SUPPORTER, R.VIDEO_EDITOR, R.DESIGNER], [], NONE)).toEqual([R.ACCOUNT_MANAGER, R.DESIGNER]);
    expect(offeredRoles([R.ACCOUNT_MANAGER, R.SUPPORTER, R.VIDEO_EDITOR, R.DESIGNER], [], VIDEO_ONLY)).toEqual([R.ACCOUNT_MANAGER, R.VIDEO_EDITOR, R.DESIGNER]);
  });

  it('keeps a role the record already holds, so saving never drops it', () => {
    expect(offeredRoles([R.ACCOUNT_MANAGER, R.SUPPORTER, R.SOFTWARE_DEVELOPER], [R.SOFTWARE_DEVELOPER], NONE)).toEqual([R.ACCOUNT_MANAGER, R.SOFTWARE_DEVELOPER]);
  });

  it('keeps the order it was given', () => {
    expect(offeredRoles([R.SOFTWARE_DEVELOPER, R.ACCOUNT_MANAGER, R.SUPPORTER], [], BOTH)).toEqual([R.SOFTWARE_DEVELOPER, R.ACCOUNT_MANAGER, R.SUPPORTER]);
  });
});

describe('the environment switches', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const availabilityWith = async (video: string, support: string) => {
    vi.resetModules();
    vi.stubEnv('VITE_VIDEO_ROLES', video);
    vi.stubEnv('VITE_SUPPORT_MARKETING_DEV_ROLES', support);
    return (await import('./roleReleases')).ROLE_AVAILABILITY;
  };

  it('are on only for exactly "true", each on its own', async () => {
    expect(await availabilityWith('true', 'true')).toEqual(BOTH);
    expect(await availabilityWith('true', 'false')).toEqual(VIDEO_ONLY);
    expect(await availabilityWith('false', 'true')).toEqual({ video: false, supportMarketingDev: true });
    for (const value of ['', 'TRUE', '1', 'yes', ' true']) {
      expect(await availabilityWith(value, value), JSON.stringify(value)).toEqual(NONE);
    }
  });
});
