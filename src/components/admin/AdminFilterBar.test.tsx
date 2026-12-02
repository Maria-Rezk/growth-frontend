// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import type { SharedFilters } from '@/hooks/useDashboardFilters';

const CLIENT = '00000000-0000-4000-8000-000000000001';
const EMPLOYEE = '20000000-0000-4000-8000-000000000001';
let clientsLoad: () => Promise<unknown> = async () => [{ id: CLIENT, name: 'Acme', status: 'ACTIVE' }];
vi.mock('@/services/companies', () => ({ companiesService: { list: () => clientsLoad() } }));
vi.mock('@/services/users', () => ({ usersService: { list: async () => [{ id: EMPLOYEE, fullName: 'Rana', email: 'rana@example.test', status: 'ACTIVE', clients: [] }] } }));

const { AdminFilterBar } = await import('./AdminFilterBar');

const TODAY = '2026-11-12';

/** The bar wired to state the way the page wires it to the URL, recording every committed change. */
function Harness({ initial, changes, resets }: { initial: SharedFilters; changes: Array<Partial<SharedFilters>>; resets: { count: number } }) {
  const [filters, setFilters] = useState<SharedFilters>(initial);
  return (
    <AdminFilterBar
      filters={filters}
      today={TODAY}
      onChange={(patch) => { changes.push(patch); setFilters((current) => ({ ...current, ...patch })); }}
      onReset={() => { resets.count += 1; setFilters({ from: TODAY, to: TODAY }); }}
    />
  );
}

function setup(initial: SharedFilters = { from: TODAY, to: TODAY }) {
  const changes: Array<Partial<SharedFilters>> = [];
  const resets = { count: 0 };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Harness initial={initial} changes={changes} resets={resets} />
    </QueryClientProvider>,
  );
  return { changes, resets };
}

const preset = (name: string) => screen.getByRole('button', { name });

afterEach(() => {
  cleanup();
  clientsLoad = async () => [{ id: CLIENT, name: 'Acme', status: 'ACTIVE' }];
});

describe('dashboard filter bar', () => {
  it('presets set both dates, inclusive of today, and show which is active', () => {
    const { changes } = setup();
    expect(preset('Today')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(preset('Last 7 days'));
    expect(changes.at(-1)).toEqual({ from: '2026-11-06', to: TODAY });
    expect(preset('Last 7 days')).toHaveAttribute('aria-pressed', 'true');
    expect(preset('Today')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(preset('Last 30 days'));
    expect(changes.at(-1)).toEqual({ from: '2026-10-14', to: TODAY });
    expect(screen.getByTestId('dashboard-range')).toHaveTextContent(/\(last 30 days\)/);
  });

  it('a manual date clears the active preset and reads as a custom range', () => {
    setup();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-10' } });
    for (const name of ['Today', 'Last 7 days', 'Last 30 days']) expect(preset(name)).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('dashboard-range')).toHaveTextContent(/custom range/);
  });

  it('a manual range equal to a preset lights that preset', () => {
    setup();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-06' } });
    expect(preset('Last 7 days')).toHaveAttribute('aria-pressed', 'true');
  });

  it('refuses a start after the end: message on the field, nothing sent, numbers unchanged', () => {
    const { changes } = setup({ from: '2026-11-06', to: TODAY });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-20' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The start date must be on or before the end date.');
    expect(screen.getByLabelText('From')).toHaveAttribute('aria-invalid', 'true');
    expect(changes).toEqual([]);

    // Fixing the other end makes the range valid again, and it is sent.
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-25' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(changes.at(-1)).toEqual({ from: '2026-11-20', to: '2026-11-25' });
  });

  it('an end before the start is reported on the end date', () => {
    setup({ from: '2026-11-06', to: TODAY });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be on or after the start date.');
  });

  it('a cleared date is an error, not a silent reset', () => {
    const { changes } = setup();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an end date.');
    expect(changes).toEqual([]);
  });

  it('states the range in words and names the timezone', () => {
    setup({ from: '2026-11-06', to: TODAY });
    expect(screen.getByTestId('dashboard-range')).toHaveTextContent(/Nov.*6.*2026.*Nov.*12.*2026/);
    expect(screen.getByTestId('dashboard-range')).toHaveTextContent(/Asia\/Amman/);
  });

  it('client and employee send their ids; the empty option clears them', async () => {
    const { changes } = setup();
    await screen.findByRole('option', { name: 'Acme' });
    fireEvent.change(screen.getByLabelText('Client'), { target: { value: CLIENT } });
    expect(changes.at(-1)).toEqual({ clientId: CLIENT });
    await screen.findByRole('option', { name: 'Rana' });
    fireEvent.change(screen.getByLabelText('Employee'), { target: { value: EMPLOYEE } });
    expect(changes.at(-1)).toEqual({ employeeId: EMPLOYEE });
    fireEvent.change(screen.getByLabelText('Client'), { target: { value: '' } });
    expect(changes.at(-1)).toEqual({ clientId: undefined });
  });

  it('a selected client the list does not (yet) hold is never shown as "All clients"', async () => {
    clientsLoad = () => new Promise(() => {});
    setup({ from: TODAY, to: TODAY, clientId: CLIENT });
    expect((screen.getByLabelText('Client') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Loading client…');
    cleanup();

    clientsLoad = async () => [];
    setup({ from: TODAY, to: TODAY, clientId: CLIENT });
    await waitFor(() => expect((screen.getByLabelText('Client') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Unknown client'));
  });

  it('Reset returns to the documented default: today, every client, every employee', async () => {
    const { resets } = setup({ from: '2026-10-14', to: TODAY, clientId: CLIENT, employeeId: EMPLOYEE });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(resets.count).toBe(1);
    expect(preset('Today')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('From')).toHaveValue(TODAY);
    expect(screen.getByLabelText('Client')).toHaveValue('');
    expect(screen.getByLabelText('Employee')).toHaveValue('');
  });
});
