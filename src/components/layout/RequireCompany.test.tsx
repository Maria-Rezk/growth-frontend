// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Company, SessionMembership } from '@/types/domain';

let platformRole = 'USER';
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', platformRole } }),
}));

const A = { id: 'A', name: 'Alpha' } as Company;
const B = { id: 'B', name: 'Beta' } as Company;
vi.mock('@/services/companies', () => ({ companiesService: { list: async () => [A, B], members: async () => [] } }));

const held = (company: Company): SessionMembership => ({ id: `m-${company.id}`, companyId: company.id, roles: ['ACCOUNT_MANAGER'], status: 'ACTIVE' });
let myMemberships: SessionMembership[] | Error = [];
vi.mock('@/services/memberships', () => ({
  membershipsService: {
    mine: async () => {
      if (myMemberships instanceof Error) throw myMemberships;
      return myMemberships;
    },
  },
}));

import { useCompany } from '@/context/CompanyContext';
import { CompanyProvider } from '@/context/CompanyProvider';
import { RequireCompany } from './RequireCompany';

/** A page with state of its own: a draft the person has half typed for ONE client. */
function Page({ companyId }: { companyId: string }) {
  const [draft, setDraft] = useState('');
  return (
    <>
      <span data-testid="client">{companyId}</span>
      <input aria-label="draft" value={draft} onChange={(event) => setDraft(event.target.value)} />
    </>
  );
}

let switchTo: (id: string) => void;
function Switcher() {
  switchTo = useCompany().setActiveCompanyId;
  return null;
}

const page = (url = '/tasks') => (
  <MemoryRouter initialEntries={[url]}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CompanyProvider>
        <Switcher />
        <RequireCompany>{(companyId) => <Page companyId={companyId} />}</RequireCompany>
        <LocationProbe />
      </CompanyProvider>
    </QueryClientProvider>
  </MemoryRouter>
);

/** The query string the page ended up on. */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="search">{location.search}</span>;
}

beforeEach(() => {
  window.localStorage.setItem('growth.activeCompanyId', 'A');
  myMemberships = [];
});

afterEach(() => {
  cleanup();
  platformRole = 'USER';
});

describe('RequireCompany', () => {
  it('says the roles are unknown, with a retry, when the memberships could not be read', async () => {
    myMemberships = new Error('down');
    render(page());

    await waitFor(() => expect(screen.getByText(/could not confirm your role/i)).not.toBeNull());
    expect(screen.getByRole('button', { name: /try again/i })).not.toBeNull();
  });

  it('does not say so to a platform admin, who needs no role', async () => {
    myMemberships = new Error('down');
    platformRole = 'SUPER_ADMIN';
    render(page());

    await waitFor(() => expect(screen.getByTestId('client').textContent).toBe('A'));
    expect(screen.queryByText(/could not confirm your role/i)).toBeNull();
  });

  it('says nothing when the memberships were read and are simply empty', async () => {
    myMemberships = [];
    render(page());

    await waitFor(() => expect(screen.getByTestId('client').textContent).toBe('A'));
    expect(screen.queryByText(/could not confirm your role/i)).toBeNull();
  });

  it('drops what a page was holding when the person switches client', async () => {
    myMemberships = [held(A), held(B)];
    render(page());

    await waitFor(() => expect(screen.getByTestId('client').textContent).toBe('A'));
    fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'secret plan for Alpha' } });
    expect((screen.getByLabelText('draft') as HTMLInputElement).value).toBe('secret plan for Alpha');

    act(() => switchTo('B'));

    // Same page, new client: Alpha's half-typed draft must not follow the person into Beta.
    expect(screen.getByTestId('client').textContent).toBe('B');
    expect((screen.getByLabelText('draft') as HTMLInputElement).value).toBe('');
  });

  it('a ?client= link switches to that client before the page renders, then drops the parameter', async () => {
    myMemberships = [held(A), held(B)];
    const seen: string[] = [];
    function Recorder({ companyId }: { companyId: string }) {
      seen.push(companyId);
      return <span data-testid="client">{companyId}</span>;
    }
    render(
      <MemoryRouter initialEntries={['/tasks?client=B&due=overdue']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <CompanyProvider>
            <RequireCompany>{(companyId) => <Recorder companyId={companyId} />}</RequireCompany>
            <LocationProbe />
          </CompanyProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId('client').textContent).toBe('B'));
    // The page never mounted for the previously active client, so it never fetched Alpha's data.
    expect(seen).not.toContain('A');
    expect(screen.getByTestId('search').textContent).toBe('?due=overdue');
    expect(window.localStorage.getItem('growth.activeCompanyId')).toBe('B');
  });

  it('refuses a ?client= the person cannot reach, says so, and stays where they were', async () => {
    myMemberships = [held(A), held(B)];
    render(page('/tasks?client=Z'));

    await waitFor(() => expect(screen.getByTestId('client').textContent).toBe('A'));
    expect(screen.getByText(/link was for a client you cannot open/i)).not.toBeNull();
    expect(screen.getByTestId('search').textContent).toBe('');
  });
});
