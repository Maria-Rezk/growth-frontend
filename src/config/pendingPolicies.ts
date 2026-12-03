import type { Membership } from '@/types/domain';
import { canWorkLeads } from '@/utils/leadFollowUp';

/*
  Business rules built behind a switch while the Product Owner decided them
  (docs/product-decisions-2026-12-01.md).

  A switch is turned on by a reviewed one-line commit that names the decision
  and the date it was approved — never an environment variable, because these
  are product rules, not deployment state. The behaviour behind each switch is
  built and tested in both positions, so turning one back off needs no new code.

  Both switches below were approved by the Product Owner on 3 December 2026.
  The server-side guards are BE-05 and BE-08. What the frontend offers is
  guidance, never the authorization: the API decides.
*/
export const PENDING_POLICIES = {
  /**
   * PO-11 (with PO-09). Lead "Assigned to" pickers offer only members who can
   * open and update a lead (Account Manager, Supporter, Sales Agent). Off: every
   * active member is offered, as before the audit.
   * APPROVED 2026-12-03 (PO-11, option A).
   */
  leadAssigneesMustWorkLeads: true,
  /**
   * PO-03. A non-admin cannot remove their own membership from the Members
   * page. Off: they can, after a confirmation that says it is their own access.
   * APPROVED 2026-12-03 (PO-03, option A).
   */
  blockSelfRemoval: true,
} as const;

export type PendingPolicy = keyof typeof PENDING_POLICIES;

export function isPolicyOn(policy: PendingPolicy): boolean {
  return PENDING_POLICIES[policy];
}

/** The lead assignee filter for `AssigneeOptions`, or none when PO-11 is switched off. */
export function leadAssigneeFilter(): ((member: Membership) => boolean) | undefined {
  return isPolicyOn('leadAssigneesMustWorkLeads') ? canWorkLeads : undefined;
}
