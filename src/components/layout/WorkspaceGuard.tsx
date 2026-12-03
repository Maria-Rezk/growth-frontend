import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient, type Query } from '@tanstack/react-query';
import { useCompany } from '@/context/CompanyContext';
import { useClientView } from '@/hooks/useClientView';
import { MY_MEMBERSHIPS_KEY, MY_WORK_KEY } from '@/lib/queryClient';
import { membershipRoles } from '@/utils/roles';

/** Who the person is and what they hold: kept across a workspace change, everything else is not. */
const keep = (query: Query) => query.queryKey[0] === MY_MEMBERSHIPS_KEY[0] && query.queryKey[1] === MY_MEMBERSHIPS_KEY[1];

/**
 * Keeps one workspace's data out of another.
 *
 * Queries are keyed by client, and the whole cache is dropped when the
 * signed-in identity changes (AuthProvider). On top of that:
 *
 * - **Entering or leaving a client portal** — switching to a client where the
 *   person is only Client Owner / Reviewer, or from one, or the same client
 *   changing kind because a role was added or removed: the person lands on
 *   the new workspace's home (replacing the history entry, so Back does not
 *   reopen a page of the old one), and once the old workspace's pages have
 *   unmounted, every cached query except their own memberships is dropped.
 *   Nothing fetched under the old workspace is left to be shown in the new.
 * - **Roles changing on the active client without changing its kind**
 *   (Account Manager → Designer): that client's cached data is reset, so every
 *   open screen re-reads it under the new roles, and cross-client lists
 *   (My work, search) are dropped.
 *
 * Renders nothing. Lives inside CompanyProvider and the router.
 */
export function WorkspaceGuard() {
  const { activeCompanyId, currentMembership } = useCompany();
  const { isClient, ready } = useClientView();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
  const seen = useRef<{ companyId: string; isClient: boolean; roles: string } | null>(null);
  const purgePending = useRef(false);

  const roles = [...membershipRoles(currentMembership)].sort().join(',');

  useEffect(() => {
    if (!ready || !activeCompanyId) return;
    const before = seen.current;
    seen.current = { companyId: activeCompanyId, isClient, roles };
    if (!before) return;

    if (before.isClient !== isClient) {
      purgePending.current = true;
      navigate('/', { replace: true });
      return;
    }
    if (before.companyId === activeCompanyId && before.roles !== roles) {
      void queryClient.resetQueries({ queryKey: ['companies', activeCompanyId] });
      queryClient.removeQueries({ queryKey: ['search', activeCompanyId] });
      queryClient.removeQueries({ queryKey: MY_WORK_KEY });
    }
  }, [activeCompanyId, isClient, navigate, queryClient, ready, roles]);

  /*
    After the navigation above has committed, the old workspace's pages are
    unmounted, so their queries have no observer left. Dropping only queries
    nobody is watching means no screen is left holding a query that was taken
    out from under it, and nothing of the old workspace is re-requested.
  */
  useEffect(() => {
    if (!purgePending.current) return;
    purgePending.current = false;
    queryClient.removeQueries({ predicate: (query) => !keep(query) && query.getObserversCount() === 0 });
  }, [locationKey, queryClient]);

  return null;
}
