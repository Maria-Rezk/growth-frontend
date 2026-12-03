import { useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { isPlatformAdmin, type Company } from '@/types/domain';
import { getActiveRoles } from '@/utils/permissions';
import { isClientSideOnly } from '@/utils/roles';

export type WorkspaceMode = 'agency' | 'client';

/**
 * Which kind of workspace each reachable client is for the signed-in person
 * (PO-01, approved 3 Dec 2026).
 *
 * A client where every role the person holds is Client Owner / Reviewer is a
 * *client portal*; anything else is the *agency* workspace. This is the same
 * rule the API applies per client (`MembershipsService.isClientOnlyMember`), read
 * from the person's own `/me/memberships`. It decides what the UI offers; the
 * API decides what it returns.
 *
 * Platform admins are never in a client portal.
 */
export function useWorkspaces(): {
  agencyCompanies: Company[];
  clientCompanies: Company[];
  modeOf: (companyId: string | null | undefined) => WorkspaceMode;
} {
  const { user } = useAuth();
  const { companies, memberships } = useCompany();
  const admin = isPlatformAdmin(user?.platformRole);

  return useMemo(() => {
    const modeOf = (companyId: string | null | undefined): WorkspaceMode =>
      !admin && companyId && isClientSideOnly(getActiveRoles(memberships, companyId)) ? 'client' : 'agency';
    return {
      agencyCompanies: companies.filter((company) => modeOf(company.id) === 'agency'),
      clientCompanies: companies.filter((company) => modeOf(company.id) === 'client'),
      modeOf,
    };
  }, [admin, companies, memberships]);
}
