// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import { LocaleProvider } from '@/context/LocaleProvider';
import { CompanyMembershipRole, type Lead, type Membership, type Task } from '@/types/domain';
import type { Permission } from '@/utils/permissions';

/*
  Members, as an Account Manager (not a platform admin) sees it — audit
  finding MEM-01.
  - Safe now: the dialog says what open work the person still holds, since
    removal hands nothing on; removing yourself is named as such and your
    access is re-read afterwards.
  - Pending PO-03 (config/pendingPolicies.ts, off): no Remove on your own row.
*/

const granted = vi.hoisted(() => new Set<string>());
const holdings = vi.hoisted(() => ({ tasks: [] as unknown[], leads: [] as unknown[] }));
const removeMember = vi.hoisted(() => vi.fn(async () => undefined));
const refreshMemberships = vi.hoisted(() => vi.fn(async () => undefined));
const policies = vi.hoisted(() => ({ blockSelfRemoval: false }));

const member = (id: string, userId: string, fullName: string, roles: CompanyMembershipRole[]): Membership => ({
  id, companyId: 'client-1', userId, roles, role: roles[0], status: 'ACTIVE',
  user: { id: userId, email: `${userId}@example.test`, fullName },
} as Membership);

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', email: 'me@example.test', platformRole: 'USER' } }),
}));
vi.mock('@/context/CompanyContext', () => ({
  useCompany: () => ({ refreshMemberships }),
}));
vi.mock('@/components/layout/RequireCompany', () => ({
  RequireCompany: ({ children }: { children: (companyId: string) => ReactNode }) => <>{children('client-1')}</>,
}));
vi.mock('@/hooks/usePermission', () => ({
  usePermission: (permission: Permission) => granted.has(permission),
  useCan: () => (permission: Permission) => granted.has(permission),
}));
vi.mock('@/services/companies', () => ({
  companiesService: {
    members: vi.fn(async () => [
      member('m-me', 'me', 'Amir Manager', [CompanyMembershipRole.ACCOUNT_MANAGER]),
      member('m-dina', 'dina', 'Dina Designer', [CompanyMembershipRole.DESIGNER]),
    ]),
    removeMember,
    updateMember: vi.fn(),
  },
}));
vi.mock('@/config/pendingPolicies', () => ({
  isPolicyOn: (policy: keyof typeof policies) => policies[policy],
}));
vi.mock('@/services/invitations', () => ({ invitationsService: { list: vi.fn(async () => []), create: vi.fn() } }));
vi.mock('@/services/tasks', () => ({ tasksService: { list: vi.fn(async () => holdings.tasks) } }));
vi.mock('@/services/leads', () => ({ leadsService: { list: vi.fn(async () => holdings.leads) } }));

const { MembersPage } = await import('./MembersPage');

function setup(permissions: Permission[]) {
  granted.clear();
  permissions.forEach((permission) => granted.add(permission));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocaleProvider>
        <ConfirmProvider>
          <MemoryRouter>
            <MembersPage />
          </MemoryRouter>
        </ConfirmProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

async function rowOf(name: string) {
  const row = (await screen.findByText(name)).closest('tr');
  if (!row) throw new Error(`No row for ${name}`);
  return within(row);
}

afterEach(() => {
  cleanup();
  removeMember.mockClear();
  refreshMemberships.mockClear();
  policies.blockSelfRemoval = false;
  holdings.tasks = [];
  holdings.leads = [];
});

describe('Members: an Account Manager removing people (MEM-01)', () => {
  it('PO-03 pending (switch off): your own row keeps Remove, and the dialog says it is your own access', async () => {
    setup(['members:manage']);
    await userEvent.click((await rowOf('Amir Manager')).getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/You are removing/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove my access' }));
    expect(removeMember).toHaveBeenCalledWith('client-1', 'm-me');
    // Your access here just ended: the app re-reads it.
    await vi.waitFor(() => expect(refreshMemberships).toHaveBeenCalled());
  });

  it('PO-03 approved (switch on): Remove on somebody else, never on your own row', async () => {
    policies.blockSelfRemoval = true;
    setup(['members:manage', 'leads:manage']);
    expect((await rowOf('Dina Designer')).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    const own = await rowOf('Amir Manager');
    expect(own.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(own.getByText('You')).toBeInTheDocument();
  });

  it('removing somebody else does not re-read your own access', async () => {
    setup(['members:manage']);
    await userEvent.click((await rowOf('Dina Designer')).getByRole('button', { name: 'Remove' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await vi.waitFor(() => expect(removeMember).toHaveBeenCalledWith('client-1', 'm-dina'));
    expect(refreshMemberships).not.toHaveBeenCalled();
  });

  it('says what open work the person still holds before removing them', async () => {
    holdings.tasks = [
      { id: 't1', status: 'IN_PROGRESS' },
      { id: 't2', status: 'TODO' },
      { id: 't3', status: 'DONE' },
    ] as Task[];
    holdings.leads = [{ id: 'l1', status: 'CONTACTED' }, { id: 'l2', status: 'WON' }] as Lead[];
    setup(['members:manage', 'leads:manage']);
    await userEvent.click((await rowOf('Dina Designer')).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('2 open tasks and 1 open lead assigned to them')).toBeInTheDocument();
  });

  it('says so plainly when they hold nothing, and removes on confirm', async () => {
    setup(['members:manage']);
    await userEvent.click((await rowOf('Dina Designer')).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('They have no open task on this client.')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    expect(removeMember).toHaveBeenCalledWith('client-1', 'm-dina');
  });
});
