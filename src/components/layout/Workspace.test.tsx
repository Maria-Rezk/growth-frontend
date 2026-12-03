// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CompanyMembershipRole, type Company, type SessionMembership } from '@/types/domain';

/*
  PO-01 phase 1: the workspace a person is in — the agency app or a client portal —
  follows what they are on the active client, and switching between the two
  never carries the old workspace's page or data across.
*/
const R = CompanyMembershipRole;
const state = vi.hoisted(() => ({
  platformRole: 'USER',
  activeCompanyId: 'a' as string | null,
  companies: [] as Company[],
  memberships: [] as SessionMembership[],
  setActiveCompanyId: vi.fn(),
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', email: 'me@example.test', platformRole: state.platformRole } }),
}));
vi.mock('@/context/CompanyContext', () => ({
  useCompany: () => {
    const membership = state.memberships.find((item) => item.companyId === state.activeCompanyId) ?? null;
    return {
      companies: state.companies,
      memberships: state.memberships,
      activeCompanyId: state.activeCompanyId,
      activeCompany: state.companies.find((company) => company.id === state.activeCompanyId) ?? null,
      currentMembership: membership,
      setActiveCompanyId: state.setActiveCompanyId,
      loading: false,
    };
  },
}));

const { CompanySwitcher } = await import('./CompanySwitcher');
const { WorkspaceGuard } = await import('./WorkspaceGuard');
const { useWorkspaces } = await import('@/hooks/useWorkspaces');

const company = (id: string, name: string): Company => ({ id, name });
const membership = (companyId: string, ...roles: CompanyMembershipRole[]): SessionMembership =>
  ({ id: `m-${companyId}`, companyId, roles, status: 'ACTIVE' }) as SessionMembership;

function Where() {
  const location = useLocation();
  return <output aria-label="path">{location.pathname}</output>;
}

function Workspaces() {
  const { agencyCompanies, clientCompanies } = useWorkspaces();
  return <p>agency:{agencyCompanies.map((c) => c.id).join(',')} client:{clientCompanies.map((c) => c.id).join(',')}</p>;
}

function tree(path: string, children: React.ReactNode, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="*" element={<>{children}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderAt(path: string, children: React.ReactNode, client = new QueryClient()) {
  const view = render(tree(path, children, client));
  // Same element types, so React keeps the router's history: only the mocked session changed.
  return { ...view, again: () => view.rerender(tree(path, children, client)) };
}

afterEach(() => {
  cleanup();
  state.platformRole = 'USER';
  state.activeCompanyId = 'a';
  state.setActiveCompanyId.mockReset();
});

describe('useWorkspaces', () => {
  it('a client where every role is Client Owner / Reviewer is a client portal; any agency role makes it agency', () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova'), company('c', 'Cedar')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER), membership('c', R.CLIENT_OWNER, R.DESIGNER)];
    renderAt('/', <Workspaces />);
    expect(screen.getByText('agency:a,c client:b')).toBeInTheDocument();
  });

  it('a platform admin is never in a client portal', () => {
    state.platformRole = 'SUPER_ADMIN';
    state.companies = [company('b', 'Nova')];
    state.memberships = [membership('b', R.CLIENT_OWNER)];
    renderAt('/', <Workspaces />);
    expect(screen.getByText('agency:b client:')).toBeInTheDocument();
  });
});

describe('CompanySwitcher (PO-01)', () => {
  it('groups agency clients and client portals for somebody who has both', () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER)];
    renderAt('/my-work', <CompanySwitcher />);
    const select = screen.getByRole('combobox', { name: 'Client' });
    expect(within(select).getByRole('group', { name: 'Agency workspaces' })).toHaveTextContent('Atlas');
    expect(within(select).getByRole('group', { name: 'Client portal' })).toHaveTextContent('Nova');
  });

  it('keeps the plain list for somebody with one kind of workspace', () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.DESIGNER)];
    renderAt('/my-work', <CompanySwitcher />);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('switching from an agency task to a client portal lands on that workspace home', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER)];
    renderAt('/tasks/t-1', <CompanySwitcher />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Client' }), 'b');
    expect(state.setActiveCompanyId).toHaveBeenCalledWith('b');
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/$/);
  });

  it('within the same kind, a record page goes to its list and a list page stays', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.DESIGNER)];
    renderAt('/posts/p-9', <CompanySwitcher />);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Client' }), 'b');
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/posts$/);
  });
});

/*
  The guard, by persona. Each test seeds the cache the way the old workspace
  left it, changes the session the way a switch or a membership re-read does,
  and checks what is left to be shown.
*/
const AGENCY_TASK = ['companies', 'a', 'tasks', 't1'];
const INTERNAL_COMMENTS = ['companies', 'a', 'posts', 'p1', 'comments'];
const MY_WORK = ['my-work', 'tasks', { companies: ['a'] }];
const SEARCH = ['search', 'a', 'tasks', 'q'];
const MEMBERSHIPS = ['me', 'memberships', 'me'];

function seed(client: QueryClient) {
  client.setQueryData(AGENCY_TASK, { id: 't1', title: 'Internal' });
  client.setQueryData(INTERNAL_COMMENTS, [{ id: 'c1', isInternal: true }]);
  client.setQueryData(MY_WORK, [{ id: 't1' }]);
  client.setQueryData(SEARCH, [{ id: 't1' }]);
  client.setQueryData(MEMBERSHIPS, ['kept']);
}

/** A screen of the new workspace that is still reading a query when the purge runs. */
function Watching({ queryKey }: { queryKey: unknown[] }) {
  useQuery({ queryKey, queryFn: () => new Promise<never>(() => undefined) });
  return null;
}

describe('WorkspaceGuard, staff-only (agency roles on every client)', () => {
  it('moving to another agency client drops nothing and stays put: the keys already keep clients apart', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.DESIGNER)];
    const client = new QueryClient();
    seed(client);
    const view = renderAt('/tasks', <WorkspaceGuard />, client);
    state.activeCompanyId = 'b';
    await act(async () => { view.again(); });
    expect(client.getQueryData(AGENCY_TASK)).toBeDefined();
    expect(client.getQueryData(MY_WORK)).toBeDefined();
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/tasks$/);
  });

  it('a role change on the active client resets its data and drops My work and search', async () => {
    state.companies = [company('a', 'Atlas')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER)];
    const client = new QueryClient();
    seed(client);
    client.setQueryData(['companies', 'b', 'posts'], ['other client']);
    const view = renderAt('/tasks', <WorkspaceGuard />, client);
    state.memberships = [membership('a', R.DESIGNER)];
    await act(async () => { view.again(); });
    expect(client.getQueryData(AGENCY_TASK)).toBeUndefined();
    expect(client.getQueryData(INTERNAL_COMMENTS)).toBeUndefined();
    expect(client.getQueryData(MY_WORK)).toBeUndefined();
    expect(client.getQueryData(SEARCH)).toBeUndefined();
    expect(client.getQueryData(['companies', 'b', 'posts'])).toEqual(['other client']);
    // Still an agency workspace: the person stays where they are, and the page re-reads.
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/tasks$/);
  });
});

describe('WorkspaceGuard, client-only (Client Owner / Reviewer everywhere)', () => {
  it('opening the portal changes nothing: there is no earlier workspace to clear', async () => {
    state.companies = [company('b', 'Nova')];
    state.activeCompanyId = 'b';
    state.memberships = [membership('b', R.CLIENT_REVIEWER)];
    const client = new QueryClient();
    client.setQueryData(['companies', 'b', 'posts'], ['p1']);
    const view = renderAt('/posts', <WorkspaceGuard />, client);
    await act(async () => { view.again(); });
    expect(client.getQueryData(['companies', 'b', 'posts'])).toEqual(['p1']);
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/posts$/);
  });
});

describe('WorkspaceGuard, mixed roles on one client (Client Owner + Designer)', () => {
  it('is the agency workspace; losing the agency role drops everything fetched as staff and lands home', async () => {
    state.companies = [company('a', 'Atlas')];
    state.memberships = [membership('a', R.CLIENT_OWNER, R.DESIGNER)];
    const client = new QueryClient();
    seed(client);
    const view = renderAt('/posts/p1', <WorkspaceGuard />, client);
    expect(client.getQueryData(INTERNAL_COMMENTS)).toBeDefined();

    state.memberships = [membership('a', R.CLIENT_OWNER)];
    await act(async () => { view.again(); });
    expect(client.getQueryData(AGENCY_TASK)).toBeUndefined();
    expect(client.getQueryData(INTERNAL_COMMENTS)).toBeUndefined();
    expect(client.getQueryData(MY_WORK)).toBeUndefined();
    expect(client.getQueryData(SEARCH)).toBeUndefined();
    expect(client.getQueryData(MEMBERSHIPS)).toEqual(['kept']);
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/$/);
  });

  it('gaining the agency role back also lands home with a clean cache', async () => {
    state.companies = [company('a', 'Atlas')];
    state.memberships = [membership('a', R.CLIENT_OWNER)];
    const client = new QueryClient();
    client.setQueryData(['companies', 'a', 'posts'], ['portal list']);
    const view = renderAt('/posts', <WorkspaceGuard />, client);
    state.memberships = [membership('a', R.CLIENT_OWNER, R.DESIGNER)];
    await act(async () => { view.again(); });
    expect(client.getQueryData(['companies', 'a', 'posts'])).toBeUndefined();
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/$/);
  });
});

describe('WorkspaceGuard, cross-company (Account Manager on Atlas, Client Reviewer on Nova)', () => {
  it('switching to the Nova portal leaves nothing from Atlas, My work or search in the cache', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER)];
    const client = new QueryClient();
    seed(client);
    const view = renderAt('/tasks/t1', <WorkspaceGuard />, client);
    state.activeCompanyId = 'b';
    await act(async () => { view.again(); });
    expect(client.getQueryData(AGENCY_TASK)).toBeUndefined();
    expect(client.getQueryData(INTERNAL_COMMENTS)).toBeUndefined();
    expect(client.getQueryData(MY_WORK)).toBeUndefined();
    expect(client.getQueryData(SEARCH)).toBeUndefined();
    expect(client.getQueryData(MEMBERSHIPS)).toEqual(['kept']);
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/$/);
  });

  it('switching back from the Nova portal to Atlas drops what the portal read', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.activeCompanyId = 'b';
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER)];
    const client = new QueryClient();
    client.setQueryData(['companies', 'b', 'posts'], ['portal list']);
    const view = renderAt('/posts', <WorkspaceGuard />, client);
    state.activeCompanyId = 'a';
    await act(async () => { view.again(); });
    expect(client.getQueryData(['companies', 'b', 'posts'])).toBeUndefined();
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/$/);
  });

  it('a query the new workspace is already reading is left alone', async () => {
    state.companies = [company('a', 'Atlas'), company('b', 'Nova')];
    state.memberships = [membership('a', R.ACCOUNT_MANAGER), membership('b', R.CLIENT_REVIEWER)];
    const client = new QueryClient();
    seed(client);
    const view = renderAt('/tasks/t1', <><WorkspaceGuard /><Watching queryKey={['companies', 'b', 'home']} /></>, client);
    client.setQueryData(['companies', 'b', 'home'], { welcome: true });
    state.activeCompanyId = 'b';
    await act(async () => { view.again(); });
    expect(client.getQueryData(AGENCY_TASK)).toBeUndefined();
    expect(client.getQueryData(['companies', 'b', 'home'])).toEqual({ welcome: true });
  });
});
