import { describe, expect, it } from 'vitest';
import { defaultDashboardFilters, parseDashboardFilters } from './useDashboardFilters';

const NOW = Date.UTC(2026, 10, 12, 9); // 12:00 on 12 Nov in Amman
const CLIENT = '00000000-0000-4000-8000-000000000001';
const EMPLOYEE = '20000000-0000-4000-8000-000000000001';
const parse = (query: string) => parseDashboardFilters(new URLSearchParams(query), NOW);

describe('dashboard filters from the URL', () => {
  it('defaults to today (agency timezone), every client, every employee', () => {
    expect(parse('')).toEqual({ filters: { from: '2026-11-12', to: '2026-11-12', clientId: undefined, employeeId: undefined }, ignored: [] });
    expect(defaultDashboardFilters(NOW)).toEqual({ from: '2026-11-12', to: '2026-11-12', clientId: undefined, employeeId: undefined });
  });

  it('keeps a valid range, client and employee', () => {
    expect(parse(`from=2026-11-01&to=2026-11-12&clientId=${CLIENT}&employeeId=${EMPLOYEE}`)).toEqual({
      filters: { from: '2026-11-01', to: '2026-11-12', clientId: CLIENT, employeeId: EMPLOYEE },
      ignored: [],
    });
  });

  it('a one-day range in the past or future is allowed', () => {
    expect(parse('from=2026-10-01&to=2026-10-01').filters).toMatchObject({ from: '2026-10-01', to: '2026-10-01' });
  });

  it('refuses a start after the end instead of asking the API for an empty window', () => {
    expect(parse('from=2026-11-20&to=2026-11-12')).toEqual({ filters: expect.objectContaining({ from: '2026-11-12', to: '2026-11-12' }), ignored: ['range'] });
    // Only `to`, before today: the default start (today) would be after it.
    expect(parse('to=2026-11-01').ignored).toEqual(['range']);
  });

  it('refuses a date that is not YYYY-MM-DD', () => {
    expect(parse('from=12/11/2026').ignored).toEqual(['range']);
    expect(parse('from=2026-02-30&to=2026-03-01').ignored).toEqual(['range']);
  });

  it('refuses ids the API would answer with 400 on every widget', () => {
    expect(parse('clientId=acme&employeeId=bob')).toEqual({
      filters: expect.objectContaining({ clientId: undefined, employeeId: undefined }),
      ignored: ['clientId', 'employeeId'],
    });
  });
});
