// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AdminOverview } from '@/types/domain';

let answer: () => Promise<AdminOverview | null> = async () => null;
vi.mock('@/services/adminDashboard', () => ({ adminDashboardService: { overview: () => answer() } }));

const { KpiRow } = await import('./KpiRow');

const TODAY = '2026-11-12';
const CLIENT = '00000000-0000-4000-8000-000000000001';
const FIGURES: AdminOverview = {
  activeClients: 3, activeEmployees: 7, dueToday: 2, overdue: 0, blockedTasks: 1,
  waitingClientApproval: 4, leadFollowUpsToday: 5, overdueLeadFollowUps: 6, publishedToday: 0,
};

function setup(filters: Record<string, string | undefined> = { from: TODAY, to: TODAY }) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <KpiRow filters={filters} today={TODAY} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const tiles = () => within(screen.getByRole('region', { name: 'Key numbers' })).getAllByRole('link');

afterEach(cleanup);

describe('KPI row', () => {
  it('renders nine links, each named with label, count, scope and destination', async () => {
    answer = async () => FIGURES;
    setup();
    await waitFor(() => expect(screen.getByRole('link', { name: /^Active clients: 3\./ })).toBeInTheDocument());

    expect(tiles()).toHaveLength(9);
    // "All clients": the number is agency-wide, the list is one workspace — the link says so.
    expect(screen.getByRole('link', { name: 'Overdue: 0. As of now, all dates. Opens overdue tasks, for the current client only.' })).toHaveAttribute('href', '/tasks?due=overdue&kpi=overdue&kpiScope=all-clients');
    // The employees count includes client accounts, and the tile says so under the number.
    expect(screen.getByRole('link', { name: /^Active employees: 7\. Current, all dates · includes client accounts\./ })).toBeInTheDocument();
    expect(screen.getByText('Current, all dates · includes client accounts')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Blocked tasks: 1\./ })).toHaveAttribute('href', '/tasks?status=BLOCKED&kpi=blockedTasks&kpiScope=all-clients');
    expect(screen.getByRole('link', { name: /^Active clients: 3\./ })).toHaveAttribute('href', '/admin/clients?status=ACTIVE&kpi=activeClients');
  });

  it('a zero is still a link: the person can go and look', async () => {
    answer = async () => FIGURES;
    setup();
    const published = await screen.findByRole('link', { name: /^Published today: 0\./ });
    expect(published).toHaveAttribute('href', expect.stringContaining('/posts?status=PUBLISHED'));
  });

  it('while loading, every tile is already there and reads "—", not 0', async () => {
    answer = () => new Promise(() => {});
    setup();
    expect(tiles()).toHaveLength(9);
    tiles().forEach((tile) => expect(within(tile).getByText('—')).toBeInTheDocument());
    expect(screen.getByRole('region', { name: 'Key numbers' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('link', { name: /^Overdue: not available\./ })).toBeInTheDocument();
  });

  it('on error the tiles stay navigable, show "—" and offer a retry', async () => {
    answer = async () => { throw { statusCode: 500, message: 'Server down' }; };
    setup();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not be loaded/i));
    expect(tiles()).toHaveLength(9);
    tiles().forEach((tile) => expect(within(tile).getByText('—')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('an endpoint that is not shipped yet says so, and the links still work', async () => {
    answer = async () => null;
    setup();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/not available from this server/i));
    expect(tiles()).toHaveLength(9);
  });

  it('carries the selected client and period; labels say "in period" off today', async () => {
    answer = async () => FIGURES;
    setup({ from: '2026-11-06', to: TODAY, clientId: CLIENT });
    const due = await screen.findByRole('link', { name: /^Due in period: 2\./ });
    expect(due).toHaveAttribute('href', `/tasks?due=period&dueFrom=2026-11-06&dueTo=2026-11-12&kpi=dueToday&client=${CLIENT}`);
    // A client is selected, so the list matches the figure: no "current client only" warning.
    expect(due.getAttribute('aria-label')).not.toMatch(/current client only/);
    expect(screen.getByRole('link', { name: /^Follow-ups in period: 5\./ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Published in period: 0\./ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Overdue: 0\./ })).toBeInTheDocument();
  });
});
