import { describe, expect, it } from 'vitest';
import { canWorkLeads } from '@/utils/leadFollowUp';
import { PENDING_POLICIES, isPolicyOn, leadAssigneeFilter } from './pendingPolicies';

/*
  The switches for business rules the Product Owner decided. Turning one on or
  off is a deliberate, reviewed change that names the approval: if this test
  fails because a switch moved, update it in the same commit and cite the
  decision (docs/product-decisions-2026-12-01.md).
*/
describe('product policy switches', () => {
  it('PO-03 and PO-11 are on, as approved on 3 December 2026', () => {
    expect(PENDING_POLICIES).toEqual({ leadAssigneesMustWorkLeads: true, blockSelfRemoval: true });
    expect(isPolicyOn('leadAssigneesMustWorkLeads')).toBe(true);
    expect(isPolicyOn('blockSelfRemoval')).toBe(true);
  });

  it('PO-11 on: lead pickers offer only people who can work leads', () => {
    expect(leadAssigneeFilter()).toBe(canWorkLeads);
  });

  it('PO-11 switched off again: lead pickers are not filtered', () => {
    const switches = PENDING_POLICIES as { leadAssigneesMustWorkLeads: boolean };
    switches.leadAssigneesMustWorkLeads = false;
    try {
      expect(leadAssigneeFilter()).toBeUndefined();
    } finally {
      switches.leadAssigneesMustWorkLeads = true;
    }
  });
});
