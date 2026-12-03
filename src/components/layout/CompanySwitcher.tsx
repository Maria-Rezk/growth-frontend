import { useLocation, useNavigate } from 'react-router-dom';
import { useCompany } from '@/context/CompanyContext';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { Select } from '@/components/ui/Fields';
import type { Company } from '@/types/domain';

/** A page about one record of the client (`/posts/:id`, `/tasks/:id`…). Its list is the part before the id. */
const RECORD_PAGE = /^(\/(?:posts|tasks|leads|campaigns|content-plans|reports))\/[^/]+\/?$/;

// The product is already named by the logo beside this; what the top bar adds
// is which client you are working in. A static name when there is only one to
// switch to, otherwise a dropdown of every client the signed-in employee works on.
export function CompanySwitcher() {
  const { companies, activeCompany, activeCompanyId, setActiveCompanyId, loading } = useCompany();
  const { agencyCompanies, clientCompanies, modeOf } = useWorkspaces();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (loading) return <span className="muted">Loading clients…</span>;
  if (!companies.length) return <span className="pill">No client</span>;

  if (companies.length === 1) {
    return (
      <span className="company-switcher">
        <span className="company-switcher__label">Client</span> {activeCompany?.name ?? companies[0].name}
      </span>
    );
  }

  /*
    PO-01. Switching into a different kind of workspace — the agency app or a
    client portal — starts on that workspace's home, replacing this history
    entry: Back cannot return to a page of the workspace just left. Within
    the same kind, a record page goes to its list (the record belongs to the
    client just left); any other page stays where it is.
  */
  const switchTo = (companyId: string) => {
    if (companyId === activeCompanyId) return;
    const modeChanges = modeOf(companyId) !== modeOf(activeCompanyId);
    setActiveCompanyId(companyId);
    if (modeChanges) navigate('/', { replace: true });
    else {
      const record = RECORD_PAGE.exec(pathname);
      if (record) navigate(record[1], { replace: true });
    }
  };

  const option = (company: Company) => <option key={company.id} value={company.id}>{company.name}</option>;
  // Grouped only for somebody who has both kinds; everybody else sees the plain list they had.
  const grouped = agencyCompanies.length > 0 && clientCompanies.length > 0;

  return (
    <label className="company-switcher">
      <span className="company-switcher__label">Client</span>
      <Select
        aria-label="Client"
        value={activeCompanyId ?? ''}
        onChange={(event) => switchTo(event.target.value)}
      >
        {grouped ? (
          <>
            <optgroup label="Agency workspaces">{agencyCompanies.map(option)}</optgroup>
            <optgroup label="Client portal">{clientCompanies.map(option)}</optgroup>
          </>
        ) : companies.map(option)}
      </Select>
      {grouped && modeOf(activeCompanyId) === 'client' ? <span className="pill company-switcher__mode">Client portal</span> : null}
    </label>
  );
}
