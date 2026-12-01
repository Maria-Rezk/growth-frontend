import { Fragment, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCompany } from '@/context/CompanyContext';
import { KPI_PARAMS } from '@/utils/kpiLinks';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/State';

/** What somebody with no client sees, on any page that needs one and on the landing route. */
export function NoClientAssigned() {
  return (
    <EmptyState
      title="No client assigned yet"
      description="You are not assigned to any client yet — ask your manager."
    />
  );
}

export function RequireCompany({ children }: { children: (companyId: string) => React.ReactNode }) {
  const { activeCompanyId, companies, loading, error, refreshCompanies, refreshMemberships, rolesUnavailable, rolesUnavailableReason, setActiveCompanyId } = useCompany();
  const requested = useRequestedClient({ companies, loading, activeCompanyId, setActiveCompanyId });

  if (loading) return <LoadingState label="Loading clients…" />;
  if (error) return <ErrorState message={error} onRetry={refreshCompanies} />;
  // A link naming a client (`?client=<id>`, e.g. from a dashboard tile) switches first, so the page never fetches the wrong client.
  if (requested.pending) return <LoadingState label="Opening client…" />;

  // Employees never create clients — an admin assigns them to one. An empty
  // list just means nobody has done that yet, not a broken state.
  if (!activeCompanyId || companies.length === 0) return <NoClientAssigned />;

  return (
    <>
      {/* Without the person's roles every role-gated control is hidden. Say so, rather than leave a page that looks empty. */}
      {rolesUnavailable ? (
        <div className="review-note notice-row" role="status">
          {rolesUnavailableReason === 'unsupported' ? (
            // A missing endpoint, not a blip: a retry button here would only ever fail again.
            <span>Your role on this client cannot be read from this server yet, so role-based actions are hidden. An administrator can still do everything.</span>
          ) : (
            <>
              <span>We could not confirm your role on this client, so some actions are hidden.</span>
              <Button size="sm" variant="secondary" onClick={() => void refreshMemberships()}>Try again</Button>
            </>
          )}
        </div>
      ) : null}
      {requested.refused ? (
        <div className="review-note" role="status">
          <span>The link was for a client you cannot open here, so this shows {companies.find((company) => company.id === activeCompanyId)?.name ?? 'your current client'} instead.</span>
        </div>
      ) : null}
      {/* Keyed by client: everything a page holds in local state (an open dialog, a selected record, a half-typed form) belongs to one client and is dropped when the person switches. */}
      <Fragment key={activeCompanyId}>{children(activeCompanyId)}</Fragment>
    </>
  );
}
/**
 * `?client=<id>` on a client-scoped page: make that client the active
 * workspace, then drop the parameter.
 *
 * Dropping it matters. Left in the URL, it would win again on every reload
 * after the person switched client from the sidebar. The active client is
 * already remembered across reloads, so the link has done its job once it has
 * switched. A client this person cannot reach is refused, not forced.
 */
function useRequestedClient({ companies, loading, activeCompanyId, setActiveCompanyId }: {
  companies: Array<{ id: string }>;
  loading: boolean;
  activeCompanyId: string | null;
  setActiveCompanyId: (companyId: string) => void;
}): { pending: boolean; refused: boolean } {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get(KPI_PARAMS.client);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    if (!requested || loading) return;
    const reachable = companies.some((company) => company.id === requested);
    if (reachable && activeCompanyId !== requested) setActiveCompanyId(requested);
    setRefused(!reachable);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete(KPI_PARAMS.client);
      return next;
    }, { replace: true });
  }, [requested, loading, companies, activeCompanyId, setActiveCompanyId, setSearchParams]);

  return { pending: Boolean(requested), refused };
}
