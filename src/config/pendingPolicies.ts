import type { Membership } from '@/types/domain';
import { canWorkLeads } from '@/utils/leadFollowUp';

/*
  Business rules the frontend has ready but the Product Owner has not yet
  approved (docs/product-decisions-2026-12-01.md).

  Each switch is OFF, which keeps the behaviour the product had before the
  audit. Turning one on is a reviewed one-line commit that names the decision
  and the date it was approved — never an environment variable, because these
  are product rules, not deployment state. The behaviour behind each switch is
  built and tested in both positions so approval needs no new code.

  Not here on purpose: anything the frontend cannot honestly do alone. Task
  approval and cancellation (PO-02) and content plan transitions (PO-04 /
  PO-12) wait for the backend to enforce them; the frontend builds no control
  for them until then.
*/
export const PENDING_POLICIES = {
  /**
   * PO-11 (with PO-09). Lead "Assigned to" pickers offer only members who can
   * open and update a lead (Account Manager, Supporter, Sales Agent). Off: every
   * active member is offered, as before the audit.
   */
  leadAssigneesMustWorkLeads: false,
  /**
   * PO-03. A non-admin cannot remove their own membership from the Members
   * page. Off: they can, after a confirmation that says it is their own access.
   */
  blockSelfRemoval: false,
} as const;

export type PendingPolicy = keyof typeof PENDING_POLICIES;

export function isPolicyOn(policy: PendingPolicy): boolean {
  return PENDING_POLICIES[policy];
}

/** The lead assignee filter for `AssigneeOptions`, or none while PO-11 is pending. */
export function leadAssigneeFilter(): ((member: Membership) => boolean) | undefined {
  return isPolicyOn('leadAssigneesMustWorkLeads') ? canWorkLeads : undefined;
}
