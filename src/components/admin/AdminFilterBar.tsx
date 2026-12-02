import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FilterBar } from '@/components/ui/FilterBar';
import { Field, Input, Select } from '@/components/ui/Fields';
import { useAsync } from '@/hooks/useAsync';
import { queryKeys } from '@/lib/queryClient';
import { companiesService } from '@/services/companies';
import { usersService } from '@/services/users';
import { addDays, agencyTimeZone, formatYmdRange, isYmd } from '@/utils/agencyTime';
import type { IgnoredFilter, SharedFilters } from '@/hooks/useDashboardFilters';

interface QuickRange {
  label: string;
  /** Days before today the range starts on; it always ends today. */
  back: number;
}

/** Both ends inclusive: "Last 7 days" is today and the six days before it. */
const QUICK_RANGES: QuickRange[] = [
  { label: 'Today', back: 0 },
  { label: 'Last 7 days', back: 6 },
  { label: 'Last 30 days', back: 29 },
];

const IGNORED_COPY: Record<IgnoredFilter, string> = {
  range: 'the date range in the link was not valid, so today is shown',
  clientId: 'the client in the link was not valid, so every client is shown',
  employeeId: 'the employee in the link was not valid, so every employee is shown',
};

/**
 * The one filter bar every widget reads from.
 *
 * The client dropdown is a convenience, not a permission — both admin roles
 * see every client, and picking one narrows the numbers without entering that
 * client's workspace. It is populated from `GET /companies`, which already
 * returns the full list for an admin, so there is no separate admin endpoint
 * to call.
 *
 * Dates are edited as a draft and only reach the URL (and so every widget)
 * when they form a valid range. A start after the end used to go straight to
 * the API, which answered with an empty window and a row of confident zeros.
 */
export function AdminFilterBar({
  filters,
  today,
  ignored = [],
  onChange,
  onReset,
}: {
  filters: SharedFilters;
  /** Today in the agency's timezone — what the presets count back from. */
  today: string;
  ignored?: IgnoredFilter[];
  onChange: (patch: Partial<SharedFilters>) => void;
  onReset: () => void;
}) {
  const clients = useAsync(() => companiesService.list(), [], { queryKey: queryKeys.companies });
  const employees = useAsync(() => usersService.list(), [], { queryKey: queryKeys.employees });

  const from = filters.from ?? today;
  const to = filters.to ?? today;
  const [draft, setDraft] = useState({ from, to });
  const [edited, setEdited] = useState<'from' | 'to'>('from');
  // The URL is the source of truth: a preset, Reset, Back or a pasted link replaces the draft.
  useEffect(() => { setDraft({ from, to }); }, [from, to]);

  const draftError = rangeError(draft.from, draft.to, edited);
  const editDate = (key: 'from' | 'to', value: string) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    setEdited(key);
    if (!rangeError(next.from, next.to, key)) onChange({ from: next.from, to: next.to });
  };

  const activePreset = QUICK_RANGES.find((range) => to === today && from === addDays(today, -range.back));

  return (
    <FilterBar className="admin-filter-bar" role="search" aria-label="Dashboard filters">
      <div className="admin-filter-bar__fields">
        <Field label="From" htmlFor="admin-from" error={draftError?.field === 'from' ? draftError.message : undefined}>
          <Input
            id="admin-from"
            type="date"
            value={draft.from}
            max={isYmd(draft.to) ? draft.to : undefined}
            aria-invalid={draftError ? true : undefined}
            onChange={(event) => editDate('from', event.target.value)}
          />
        </Field>
        <Field label="To" htmlFor="admin-to" error={draftError?.field === 'to' ? draftError.message : undefined}>
          <Input
            id="admin-to"
            type="date"
            value={draft.to}
            min={isYmd(draft.from) ? draft.from : undefined}
            aria-invalid={draftError ? true : undefined}
            onChange={(event) => editDate('to', event.target.value)}
          />
        </Field>
        <Field label="Client" htmlFor="admin-client">
          <Select
            id="admin-client"
            value={filters.clientId ?? ''}
            onChange={(event) => onChange({ clientId: event.target.value || undefined })}
          >
            <option value="">All clients</option>
            <SelectedFallback
              id={filters.clientId}
              listed={(clients.data ?? []).some((client) => client.id === filters.clientId)}
              loading={clients.loading}
              noun="client"
            />
            {(clients.data ?? []).map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}{client.status && client.status !== 'ACTIVE' ? ` (${client.status.toLowerCase()})` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Employee" htmlFor="admin-employee">
          <Select
            id="admin-employee"
            value={filters.employeeId ?? ''}
            onChange={(event) => onChange({ employeeId: event.target.value || undefined })}
          >
            <option value="">All employees</option>
            <SelectedFallback
              id={filters.employeeId}
              listed={(employees.data ?? []).some((employee) => employee.id === filters.employeeId)}
              loading={employees.loading}
              noun="employee"
            />
            {(employees.data ?? []).map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.fullName ?? employee.email}{employee.status && employee.status !== 'ACTIVE' ? ` (${employee.status.toLowerCase()})` : ''}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="button-row" role="group" aria-label="Date presets">
        {QUICK_RANGES.map((range) => {
          const active = activePreset === range;
          return (
            <Button
              key={range.label}
              type="button"
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              aria-pressed={active}
              onClick={() => onChange({ from: addDays(today, -range.back), to: today })}
            >
              {range.label}
            </Button>
          );
        })}
        <Button type="button" size="sm" variant="ghost" onClick={onReset}>Reset</Button>
      </div>

      {/* The browser draws the date inputs in the viewer's own format (11/12 or 12/11); this says it in words. */}
      <p className="admin-filter-bar__range" aria-live="polite" data-testid="dashboard-range">
        <span>
          Showing <strong>{formatYmdRange(from, to)}</strong>
          {activePreset ? ` (${activePreset.label.toLowerCase()})` : ' (custom range)'}
        </span>
        <span>Days run midnight to midnight, {agencyTimeZone()} time.</span>
        {ignored.length ? <span role="status">Note: {ignored.map((key) => IGNORED_COPY[key]).join('; ')}.</span> : null}
      </p>
    </FilterBar>
  );
}

/** The message sits on the field the person just changed. */
function rangeError(from: string, to: string, edited: 'from' | 'to'): { field: 'from' | 'to'; message: string } | null {
  if (!isYmd(from)) return { field: 'from', message: 'Enter a start date.' };
  if (!isYmd(to)) return { field: 'to', message: 'Enter an end date.' };
  if (from > to) {
    return edited === 'from'
      ? { field: 'from', message: 'The start date must be on or before the end date.' }
      : { field: 'to', message: 'The end date must be on or after the start date.' };
  }
  return null;
}

/**
 * The selected id while it is not in the list. Without it the select falls
 * back to its first option and reads "All clients" while the numbers are for
 * one client — while the list loads, or when the id belongs to nobody listed.
 */
function SelectedFallback({ id, listed, loading, noun }: { id?: string; listed: boolean; loading: boolean; noun: string }) {
  if (!id || listed) return null;
  return <option value={id}>{loading ? `Loading ${noun}…` : `Unknown ${noun}`}</option>;
}
