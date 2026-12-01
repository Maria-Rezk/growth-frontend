import { addDays, agencyToday } from '@/utils/agencyTime';
import type { DashboardFilters } from '@/types/domain';

/**
 * Today as `YYYY-MM-DD` in the agency's timezone — the API's default range.
 *
 * Not the viewer's timezone: the server counts days in DASHBOARD_TIMEZONE,
 * and "Today" read in Los Angeles (or in Amman after 21:00 UTC) used to send
 * a different date from the one the server calls today.
 */
export function today(now: Date | number = Date.now()): string {
  return agencyToday(now);
}

/** `days` calendar days before today, in the agency's timezone. */
export function daysAgo(days: number, now: Date | number = Date.now()): string {
  return addDays(agencyToday(now), -days);
}

/** RFC 4122 shape. The API validates `clientId`/`employeeId` with `@IsUUID()`; anything else is a 400 on every widget. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/**
 * One serializer for every widget.
 *
 * Empty values are omitted entirely rather than sent blank: the API validates
 * with `whitelist` + `forbidNonWhitelisted`, so `?clientId=` is a 400 on an
 * unparseable UUID, not an ignored filter.
 */
export function serializeFilters(filters: DashboardFilters): string {
  return new URLSearchParams(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => [key, String(value)]),
  ).toString();
}

/** `path?from=…&to=…`, or `path` when nothing survives serialization. */
export function withFilters(path: string, filters: DashboardFilters): string {
  const query = serializeFilters(filters);
  return query ? `${path}?${query}` : path;
}
