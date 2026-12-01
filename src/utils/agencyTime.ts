import { env } from '@/config/env';

/*
  The agency's calendar.

  The operations dashboard API decides "today", "overdue" and every date
  range in ONE timezone — `DASHBOARD_TIMEZONE` on the server, `Asia/Amman` by
  default (backend `dashboard-time.util.ts`). A range of `from=2026-11-12`
  means 00:00:00.000 to 23:59:59.999 on that day *in that zone*, both ends
  inclusive.

  The dashboard used to compute "today" in the viewer's own timezone, so a
  viewer elsewhere — or anyone after 21:00 UTC — sent yesterday's date as
  "Today" and read numbers for the wrong day. Every calendar calculation the
  dashboard and its drill-downs make goes through this file instead, so the
  numbers on screen and the lists behind them agree with the server.
*/

/** `YYYY-MM-DD` — the one date format the dashboard filters carry. */
export type Ymd = string;

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

export function agencyTimeZone(): string {
  return env.agencyTimeZone;
}

/** True for a real calendar date written `YYYY-MM-DD` (rejects `2026-02-30`). */
export function isYmd(value: unknown): value is Ymd {
  if (typeof value !== 'string') return false;
  const match = YMD.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The calendar date the instant falls on, in the given zone. */
export function ymdInZone(instant: Date | number, timeZone: string = agencyTimeZone()): Ymd {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/** Today in the agency's timezone. */
export function agencyToday(now: Date | number = Date.now()): Ymd {
  return ymdInZone(now);
}

/** Calendar arithmetic on a date string — no clock, no timezone, no DST. */
export function addDays(ymd: Ymd, days: number): Ymd {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** How far the zone is ahead of UTC at the given instant, in ms (second precision). */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts: Record<string, string> = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant).forEach((part) => {
    if (part.type !== 'literal') parts[part.type] = part.value;
  });
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return asUtc - (instant - (((instant % 1000) + 1000) % 1000));
}

/** The UTC instant at which a wall-clock time happens in the zone. Two passes, as on the server, for DST. */
function zonedInstant(ymd: Ymd, hour: number, minute: number, second: number, ms: number, timeZone: string): number {
  const [year, month, day] = ymd.split('-').map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const first = naive - zoneOffsetMs(naive, timeZone);
  return naive - zoneOffsetMs(first, timeZone);
}

/** First millisecond of the day in the agency zone. */
export function startOfAgencyDay(ymd: Ymd, timeZone: string = agencyTimeZone()): number {
  return zonedInstant(ymd, 0, 0, 0, 0, timeZone);
}

/** Last millisecond of the day in the agency zone. */
export function endOfAgencyDay(ymd: Ymd, timeZone: string = agencyTimeZone()): number {
  return zonedInstant(ymd, 23, 59, 59, 999, timeZone);
}

/**
 * Whether an ISO timestamp falls inside `[from 00:00, to 23:59:59.999]` in the
 * agency zone — the server's `BETWEEN :start AND :end`, both ends inclusive.
 */
export function isWithinAgencyDays(value: string | null | undefined, from: Ymd, to: Ymd, timeZone: string = agencyTimeZone()): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return false;
  return time >= startOfAgencyDay(from, timeZone) && time <= endOfAgencyDay(to, timeZone);
}

/**
 * `12 Nov 2026` — a date nobody can read the wrong way round. The browser's
 * date input shows the viewer's locale (`11/12/2026` or `12/11/2026`), so the
 * dashboard states the range again in words beside it.
 */
export function formatYmd(ymd: Ymd, locale?: string): string {
  if (!isYmd(ymd)) return ymd;
  const [year, month, day] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(locale ?? documentLocale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

/** `12 Nov 2026` or `12 Nov 2026 – 18 Nov 2026`. */
export function formatYmdRange(from: Ymd, to: Ymd, locale?: string): string {
  return from === to ? formatYmd(from, locale) : `${formatYmd(from, locale)} – ${formatYmd(to, locale)}`;
}

function documentLocale(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const lang = document.documentElement.lang;
  return lang === 'ar' ? 'ar-EG' : lang || undefined;
}
