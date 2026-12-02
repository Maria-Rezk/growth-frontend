import { describe, expect, it } from 'vitest';
import { canWorkLeads } from '@/utils/leadFollowUp';
import { PENDING_POLICIES, isPolicyOn, leadAssigneeFilter } from './pendingPolicies';

/*
  The switches for business rules awaiting the Product Owner. They ship OFF:
  turning one on is a deliberate, reviewed change that names the approval.
  If this test fails because a switch was turned on, update it in the same
  commit and cite the decision (docs/product-decisions-2026-12-01.md).
*/
describe('pending product policies', () => {
  it('ships every switch off until approved', () => {
    expect(PENDING_POLICIES).toEqual({ leadAssigneesMustWorkLeads: false, blockSelfRemoval: false });
    expect(isPolicyOn('leadAssigneesMustWorkLeads')).toBe(false);
    expect(isPolicyOn('blockSelfRemoval')).toBe(false);
  });

  it('PO-11 off: lead pickers are not filtered', () => {
    expect(leadAssigneeFilter()).toBeUndefined();
  });

  it('PO-11 on: lead pickers offer only people who can work leads', () => {
    const switches = PENDING_POLICIES as { leadAssigneesMustWorkLeads: boolean };
    switches.leadAssigneesMustWorkLeads = true;
    try {
      expect(leadAssigneeFilter()).toBe(canWorkLeads);
    } finally {
      switches.leadAssigneesMustWorkLeads = false;
    }
  });
});
