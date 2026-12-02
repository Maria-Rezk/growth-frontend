// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CompanyMembershipRole, type Membership } from '@/types/domain';
import { canWorkLeads } from '@/utils/leadFollowUp';
import { AssigneeOptions } from './AssigneeOptions';

/*
  LEAD-01: lead assignee pickers offered everybody on the client, including
  designers, copywriters and the client's own contacts. None of them can open
  the Leads pages, so a lead assigned to them sent a notification that led
  nowhere and was then worked by nobody.
*/

const R = CompanyMembershipRole;
const member = (userId: string, fullName: string, roles: CompanyMembershipRole[], status: Membership['status'] = 'ACTIVE'): Membership => ({
  id: `m-${userId}`, companyId: 'c1', userId, roles, role: roles[0], status, user: { id: userId, email: `${userId}@example.test`, fullName },
} as Membership);

const team = [
  member('sami', 'Sami Sales', [R.SALES_AGENT]),
  member('amir', 'Amir Manager', [R.ACCOUNT_MANAGER]),
  member('sara', 'Sara Supporter', [R.SUPPORTER]),
  member('dina', 'Dina Designer', [R.DESIGNER]),
  member('salma', 'Salma Client', [R.CLIENT_OWNER]),
  member('rania', 'Rania Reviewer', [R.CLIENT_REVIEWER]),
  member('mixed', 'Maya Both', [R.CLIENT_OWNER, R.ACCOUNT_MANAGER]),
  member('gone', 'Gina Gone', [R.SALES_AGENT], 'SUSPENDED'),
  member('unknown', 'Uma Unknown', []),
];

function names(props: Partial<Parameters<typeof AssigneeOptions>[0]> = {}) {
  render(<select aria-label="Assigned to"><AssigneeOptions members={team} {...props} /></select>);
  return screen.getAllByRole('option').map((option) => option.textContent);
}

afterEach(cleanup);

describe('AssigneeOptions', () => {
  it('lists every active member when not restricted', () => {
    const listed = names();
    expect(listed).toEqual(expect.arrayContaining(['Sami Sales', 'Dina Designer', 'Salma Client', 'Rania Reviewer', 'Maya Both']));
    expect(listed).not.toContain('Gina Gone');
  });

  it('for leads: only people who can work a lead', () => {
    const listed = names({ canHold: canWorkLeads });
    expect(listed).toEqual(expect.arrayContaining(['Sami Sales', 'Amir Manager', 'Sara Supporter', 'Maya Both']));
    expect(listed).not.toContain('Dina Designer');
    expect(listed).not.toContain('Salma Client');
    expect(listed).not.toContain('Rania Reviewer');
    // Roles that did not load are unknown, not a refusal.
    expect(listed).toContain('Uma Unknown');
  });

  it('for leads: still lists whoever holds the lead now', () => {
    const listed = names({ canHold: canWorkLeads, currentUserId: 'dina' });
    expect(listed).toContain('Dina Designer');
    expect(listed).not.toContain('Rania Reviewer');
  });
});
