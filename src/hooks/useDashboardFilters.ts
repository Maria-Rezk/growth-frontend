import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { endOfAgencyDay, isYmd } from '@/utils/agencyTime';
import { isUuid, today } from '@/utils/dashboardFilters';
import type { DashboardFilters } from '@/types/domain';

/** Filters the user can change from the bar. Paging is per-widget, not shared. */
export type SharedFilters = Pick<DashboardFilters, 'from' | 'to' | 'clientId' | 'employeeId'>;

const KEYS = ['from', 'to', 'clientId', 'employeeId'] as const;

/** URL values the dashboard refused, so the bar can say so instead of quietly showing something else. */
export type IgnoredFilter = 'range' | 'clientId' | 'employeeId';

/**
 * The documented default state, which Reset returns to: today (in the
 * agency's timezone) to today, every client, every employee.
 */
export function defaultDashboardFilters(now: Date | number = Date.now()): SharedFilters {
  const day = today(now);
  return { from: day, to: day, clientId: undefined, employeeId: undefined };
}

/**
 * Reads the filters out of a query string, refusing what the API would reject.
 *
 * A hand-edited or stale link used to reach every widget as-is: `?clientId=x`
 * is a 400 on all twelve endpoints (the API validates `@IsUUID()`), and a
 * range whose start is after its end resolved server-side to an empty window,
 * so every dated KPI read a confident 0. Bad values now fall back to the
 * default and are reported in `ignored`.
 */
export function parseDashboardFilters(searchParams: URLSearchParams, now: Date | number = Date.now()): { filters: SharedFilters; ignored: IgnoredFilter[] } {
  const defaults = defaultDashboardFilters(now);
  const ignored: IgnoredFilter[] = [];

  const rawFrom = searchParams.get('from') || undefined;
  const rawTo = searchParams.get('to') || undefined;
  let from = rawFrom ?? defaults.from!;
  let to = rawTo ?? defaults.to!;
  if (!isYmd(from) || !isYmd(to) || from > to) {
    ignored.push('range');
    from = defaults.from!;
    to = defaults.to!;
  }

  const rawClient = searchParams.get('clientId') || undefined;
  const rawEmployee = searchParams.get('employeeId') || undefined;
  if (rawClient && !isUuid(rawClient)) ignored.push('clientId');
  if (rawEmployee && !isUuid(rawEmployee)) ignored.push('employeeId');

  return {
    filters: {
      from,
      to,
      clientId: rawClient && isUuid(rawClient) ? rawClient : undefined,
      employeeId: rawEmployee && isUuid(rawEmployee) ? rawEmployee : undefined,
    },
    ignored,
  };
}

/**
 * Today's date in the agency zone, re-rendering when it changes.
 *
 * A dashboard left open overnight with no dates in its URL used to keep
 * asking for yesterday — "today" was computed once and the 60 s poll reused
 * it. A timer set for the agency's midnight moves it on.
 */
export function useAgencyDay(): string {
  const [day, setDay] = useState(() => today());
  useEffect(() => {
    const untilMidnight = Math.max(1_000, endOfAgencyDay(day) + 1 - Date.now());
    const timer = window.setTimeout(() => setDay(today()), untilMidnight);
    return () => window.clearTimeout(timer);
  }, [day]);
  return day;
}

/**
 * Dashboard filter state, owned by the URL.
 *
 * Keeping it in the query string is the product requirement, not a nicety: a
 * filtered dashboard has to be a shareable link, and reloading must restore
 * the same view rather than snapping back to today. `replace: true` keeps the
 * back button meaning "leave the dashboard" instead of stepping backwards
 * through every filter tweak.
 */
export function useDashboardFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const day = useAgencyDay();

  // `day` moves the defaults on at midnight, and keeps `filters` one object between renders.
  const { filters, ignored } = useMemo(() => parseDashboardFilters(searchParams, endOfAgencyDay(day) - 1), [searchParams, day]);

  const setFilters = useCallback(
    (patch: Partial<SharedFilters>) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          Object.entries(patch).forEach(([key, value]) => {
            if (value) next.set(key, String(value));
            else next.delete(key);
          });
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const resetFilters = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        KEYS.forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  return { filters, ignored, setFilters, resetFilters, today: day };
}

/**
 * A single filter value held in the URL query string.
 *
 * The audit view needs two parameters the shared bar does not carry (`userId`
 * and `entityType`). Rather than widen `SharedFilters` — which every widget
 * would then include in its query key, refetching twelve endpoints when a
 * filter only one screen uses changes — those live here.
 */
export function useUrlParam(name: string): [string | undefined, (value: string | undefined) => void] {
  const [searchParams, setSearchParams] = useSearchParams();

  const set = useCallback(
    (value: string | undefined) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (value) next.set(name, value);
          else next.delete(name);
          return next;
        },
        { replace: true },
      );
    },
    [name, setSearchParams],
  );

  return [searchParams.get(name) || undefined, set];
}

/**
 * A page's filter set, held in the URL.
 *
 * `defaults` names every key and its empty value. A value equal to its
 * default is dropped from the query string, so a clean page has a clean
 * URL, and `Back` still means "leave the page". Used by the Tasks, Posts
 * and Leads screens so a filtered list is a link that can be shared, and a
 * reload does not snap back to "all".
 */
export function useUrlFilters<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void, () => void] {
  const [searchParams, setSearchParams] = useSearchParams();

  const values = useMemo(() => {
    const next = { ...defaults };
    (Object.keys(defaults) as Array<keyof T>).forEach((key) => {
      const raw = searchParams.get(String(key));
      if (raw !== null) next[key] = raw as T[keyof T];
    });
    return next;
  }, [defaults, searchParams]);

  /*
    Updates made in the same event build on one another.

    React Router's functional setSearchParams starts from the params of the
    last render, not from an update made a moment earlier in the same
    handler, so a second call erased the first. That was N-6: every Leads
    filter set its value and then page=1, and only page=1 survived, so no
    filter ever applied. Pending params are held for the rest of the current
    task and dropped after it, so the next event starts from the URL again.
  */
  const pending = useRef<URLSearchParams | null>(null);
  // Read through a ref so `set` and `reset` keep one identity, as before.
  const latest = useRef(searchParams);
  latest.current = searchParams;
  const write = useCallback(
    (change: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(pending.current ?? latest.current);
      change(next);
      if (!pending.current) queueMicrotask(() => { pending.current = null; });
      pending.current = next;
      setSearchParams(next, { replace: true });
    },
    [setSearchParams],
  );

  const set = useCallback(
    (patch: Partial<T>) => {
      write((next) => {
        Object.entries(patch).forEach(([key, value]) => {
          if (value === undefined || value === defaults[key]) next.delete(key);
          else next.set(key, String(value));
        });
      });
    },
    [defaults, write],
  );

  const reset = useCallback(() => {
    write((next) => {
      Object.keys(defaults).forEach((key) => next.delete(key));
    });
  }, [defaults, write]);

  return [values, set, reset];
}
