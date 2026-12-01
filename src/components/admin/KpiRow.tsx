import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { useAsync } from '@/hooks/useAsync';
import { queryKeys } from '@/lib/queryClient';
import { adminDashboardService } from '@/services/adminDashboard';
import { KPI_DEFINITIONS, kpiDestination, kpiLabel, kpiScopeHint, type KpiDefinition } from '@/utils/kpiLinks';
import type { AdminOverview, DashboardFilters } from '@/types/domain';

/** Poll interval for the cheap widgets. Paused while the tab is hidden. */
export const FAST_REFRESH_MS = 60_000;

/**
 * The nine-number KPI row — one request, refreshed on mount, on filter change
 * and every 60 s while the tab is visible.
 *
 * Every tile is a link to the list behind its number, carrying the dashboard
 * filters that shaped it (see `kpiLinks.ts` for each rule and destination).
 * A tile stays a link at zero, while loading and on error: the person can
 * always go and look.
 *
 * The grid is drawn in every state, so a filter change swaps the numbers in
 * place instead of collapsing nine tiles into three skeleton lines and
 * pushing the page about. A number that is not known reads "—", never 0.
 */
export function KpiRow({ filters, today }: { filters: DashboardFilters; today: string }) {
  const state = useAsync(() => adminDashboardService.overview(filters), [filters], {
    queryKey: queryKeys.adminWidget('overview', filters),
    refetchInterval: FAST_REFRESH_MS,
  });

  const overview: AdminOverview | null = state.error ? null : state.data;
  const range = { from: filters.from ?? today, to: filters.to ?? today, clientId: filters.clientId, employeeId: filters.employeeId };

  return (
    <section aria-label="Key numbers" aria-busy={state.loading || undefined} className="kpi-row">
      <div className="kpi-grid">
        {KPI_DEFINITIONS.map((definition) => {
          const destination = kpiDestination(definition.key, range);
          return (
            <Kpi
              key={definition.key}
              definition={definition}
              label={kpiLabel(definition, range, today)}
              hint={kpiScopeHint(definition, range)}
              value={state.loading ? undefined : overview?.[definition.key]}
              to={destination.to}
              description={destination.description}
            />
          );
        })}
      </div>
      {state.error ? (
        <div className="kpi-row__status notice-row" role="alert">
          <span>Key numbers could not be loaded: {state.error}</span>
          <Button size="sm" variant="secondary" onClick={() => void state.refetch()}>Retry</Button>
        </div>
      ) : !state.loading && state.data === null ? (
        <p className="kpi-row__status muted" role="status">Key numbers are not available from this server yet.</p>
      ) : null}
      {state.loading ? <span className="sr-only" role="status">Loading key numbers…</span> : null}
    </section>
  );
}

function Kpi({
  definition,
  label,
  hint,
  value,
  to,
  description,
}: {
  definition: KpiDefinition;
  label: string;
  hint: string;
  value: number | undefined;
  to: string;
  description: string;
}) {
  const known = typeof value === 'number';
  return (
    <Link
      to={to}
      className={`card metric-card kpi-tile kpi-tile--action metric-card--${definition.tone}`}
      data-kpi={definition.key}
      // One sentence for a screen reader: what, how many, under what conditions, and where it goes.
      aria-label={`${label}: ${known ? value : 'not available'}. ${hint}. Opens ${description}.`}
    >
      <span className="kpi-tile__label">{label}</span>
      {/* An em dash, never a blank — a missing number must not read as zero. */}
      <strong className="kpi-tile__value">{known ? value : '—'}</strong>
      <p className="kpi-tile__hint">{hint}</p>
    </Link>
  );
}
