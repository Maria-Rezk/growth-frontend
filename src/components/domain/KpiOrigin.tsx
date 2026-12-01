import { useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { CloseIcon } from '@/components/ui/icons';
import { CompanyContext } from '@/context/CompanyContext';
import { agencyToday, formatYmdRange, isYmd } from '@/utils/agencyTime';
import { ALL_CLIENTS_SCOPE, KPI_PARAMS, kpiDefinition, kpiLabel } from '@/utils/kpiLinks';

/**
 * Says where the person came from, and — the part that matters — anything
 * that keeps this list from matching the tile they clicked.
 *
 * Shown only on arrival from an operations-dashboard tile (`?kpi=`). The
 * filters themselves are shown and removable separately (AppliedFilters);
 * this is the explanation. Dismissing it takes the `kpi` marker out of the
 * URL and leaves every filter in place.
 */
export function KpiOriginNotice() {
  const [searchParams, setSearchParams] = useSearchParams();
  // Read softly: the admin pages that also show this notice need no client.
  const activeCompany = useContext(CompanyContext)?.activeCompany ?? null;
  const definition = kpiDefinition(searchParams.get(KPI_PARAMS.kpi));
  if (!definition) return null;

  const today = agencyToday();
  const from = searchParams.get(KPI_PARAMS.dueFrom) ?? searchParams.get(KPI_PARAMS.periodFrom) ?? today;
  const to = searchParams.get(KPI_PARAMS.dueTo) ?? searchParams.get(KPI_PARAMS.periodTo) ?? today;
  const label = kpiLabel(definition, { from, to }, today);
  const allClients = searchParams.get(KPI_PARAMS.kpiScope) === ALL_CLIENTS_SCOPE && definition.clientScopedDestination;

  const caveats: string[] = [];
  if (allClients) {
    caveats.push(`The dashboard figure covers every client; this list shows ${activeCompany?.name ?? 'the current client'} only. Choose a client in the dashboard's Client filter for a list that matches the figure exactly.`);
  }
  if (definition.key === 'publishedToday') {
    const period = isYmd(from) && isYmd(to) ? formatYmdRange(from, to) : 'the selected period';
    caveats.push(`The figure counts posts published ${period}. Posts do not record when they were published, so this list shows every published post, whatever the date.`);
  }
  if (definition.key === 'activeEmployees') {
    caveats.push('The figure counts every active user account, client contacts included. This page lists staff only, so it can show fewer.');
  }

  // A notice that explains why the list differs from the figure stays: dismissing it would leave a list that looks exact.
  const mismatch = caveats.length > 0;
  const dismiss = () => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    [KPI_PARAMS.kpi, KPI_PARAMS.kpiScope, KPI_PARAMS.periodFrom, KPI_PARAMS.periodTo].forEach((key) => next.delete(key));
    return next;
  }, { replace: true });

  return (
    <div className={mismatch ? 'kpi-origin kpi-origin--mismatch notice-row' : 'kpi-origin notice-row'} role="status" data-testid="kpi-origin">
      <div>
        <p className="kpi-origin__title">
          From the operations dashboard: {label}
          {mismatch ? ' — this list does not match the figure exactly' : ''}
        </p>
        {caveats.map((caveat) => <p key={caveat} className="kpi-origin__caveat">{caveat}</p>)}
      </div>
      {mismatch ? null : <Button size="sm" variant="ghost" onClick={dismiss}>Dismiss</Button>}
    </div>
  );
}

/**
 * A filter in the link this page could not apply — an unknown value, or a
 * date range that is not a valid range. Said out loud, never dropped quietly:
 * otherwise the list looks filtered when it is not.
 */
export function IgnoredLinkFilter({ message, onClear }: { message: string; onClear: () => void }) {
  return (
    <div className="review-note notice-row" role="status" data-testid="ignored-link-filter">
      <span>{message}</span>
      <Button size="sm" variant="secondary" onClick={onClear}>Remove from link</Button>
    </div>
  );
}

export interface AppliedFilter {
  key: string;
  label: string;
  onRemove: () => void;
}

/**
 * Filters a page applies that have no control of their own on it — the ones
 * a dashboard link brings (due window, a task's lead, a post's author).
 * Each is named in full and can be removed on its own, so nothing narrows a
 * list without saying so.
 */
export function AppliedFilters({ items }: { items: AppliedFilter[] }) {
  if (items.length === 0) return null;
  return (
    <div className="applied-filters" role="group" aria-label="Applied filters">
      <span className="applied-filters__label">Filtered by</span>
      {items.map((item) => (
        <span key={item.key} className="applied-filter">
          {item.label}
          <button type="button" onClick={item.onRemove} aria-label={`Remove filter: ${item.label}`}>
            <CloseIcon size={14} aria-hidden="true" />
          </button>
        </span>
      ))}
    </div>
  );
}
