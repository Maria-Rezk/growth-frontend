import { describe, expect, it } from 'vitest';
import { addDays, agencyTimeZone, agencyToday, endOfAgencyDay, formatYmd, formatYmdRange, isWithinAgencyDays, isYmd, startOfAgencyDay, ymdInZone } from './agencyTime';
import { daysAgo, isUuid, today } from './dashboardFilters';

// Asia/Amman is UTC+3 all year (Jordan dropped DST in 2022).
describe('agency calendar', () => {
  it('defaults to the API\'s DASHBOARD_TIMEZONE default', () => {
    expect(agencyTimeZone()).toBe('Asia/Amman');
  });

  it('"today" is the Amman date, not the viewer\'s or UTC\'s', () => {
    // 22:30 UTC on 12 Nov is 01:30 on 13 Nov in Amman, and 14:30 on 12 Nov in Los Angeles.
    const lateUtc = Date.UTC(2026, 10, 12, 22, 30);
    expect(agencyToday(lateUtc)).toBe('2026-11-13');
    expect(today(lateUtc)).toBe('2026-11-13');
    expect(ymdInZone(lateUtc, 'America/Los_Angeles')).toBe('2026-11-12');
    // 20:59:59 UTC is still the 12th in Amman; 21:00:00 is the 13th.
    expect(agencyToday(Date.UTC(2026, 10, 12, 20, 59, 59))).toBe('2026-11-12');
    expect(agencyToday(Date.UTC(2026, 10, 12, 21, 0, 0))).toBe('2026-11-13');
  });

  it('presets count back in calendar days across month and year ends', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-01-05', -29)).toBe('2026-12-07');
    expect(daysAgo(6, Date.UTC(2026, 10, 12, 9))).toBe('2026-11-06');
    expect(daysAgo(29, Date.UTC(2026, 10, 12, 9))).toBe('2026-10-14');
  });

  it('accepts only real YYYY-MM-DD dates', () => {
    expect(isYmd('2026-11-12')).toBe(true);
    expect(isYmd('2026-02-30')).toBe(false);
    expect(isYmd('12/11/2026')).toBe(false);
    expect(isYmd('2026-1-2')).toBe(false);
    expect(isYmd('')).toBe(false);
    expect(isYmd(undefined)).toBe(false);
  });

  it('a day runs 00:00:00.000 to 23:59:59.999 in the agency zone', () => {
    expect(new Date(startOfAgencyDay('2026-11-12')).toISOString()).toBe('2026-11-11T21:00:00.000Z');
    expect(new Date(endOfAgencyDay('2026-11-12')).toISOString()).toBe('2026-11-12T20:59:59.999Z');
  });

  it('is DST-correct where the zone has DST', () => {
    // New York leaves DST on 1 Nov 2026: midnight is UTC-4, the next midnight UTC-5.
    expect(new Date(startOfAgencyDay('2026-11-01', 'America/New_York')).toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(new Date(endOfAgencyDay('2026-11-01', 'America/New_York')).toISOString()).toBe('2026-11-02T04:59:59.999Z');
  });

  it('range membership is inclusive at both ends, like the API\'s BETWEEN', () => {
    expect(isWithinAgencyDays('2026-11-11T21:00:00.000Z', '2026-11-12', '2026-11-12')).toBe(true);
    expect(isWithinAgencyDays('2026-11-12T20:59:59.999Z', '2026-11-12', '2026-11-12')).toBe(true);
    expect(isWithinAgencyDays('2026-11-11T20:59:59.999Z', '2026-11-12', '2026-11-12')).toBe(false);
    expect(isWithinAgencyDays('2026-11-12T21:00:00.000Z', '2026-11-12', '2026-11-12')).toBe(false);
    expect(isWithinAgencyDays(null, '2026-11-12', '2026-11-12')).toBe(false);
    expect(isWithinAgencyDays('not a date', '2026-11-12', '2026-11-12')).toBe(false);
  });

  it('states dates with the month in words, whatever the locale', () => {
    expect(formatYmd('2026-11-02', 'en-GB')).toBe('2 Nov 2026');
    expect(formatYmd('2026-11-02', 'en-US')).toBe('Nov 2, 2026');
    expect(formatYmdRange('2026-11-06', '2026-11-12', 'en-GB')).toBe('6 Nov 2026 – 12 Nov 2026');
    expect(formatYmdRange('2026-11-12', '2026-11-12', 'en-GB')).toBe('12 Nov 2026');
  });

  it('recognises the UUIDs the API validates ids with', () => {
    expect(isUuid('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('company-1')).toBe(false);
    expect(isUuid('')).toBe(false);
  });
});
