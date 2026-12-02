import { useAsync } from '@/hooks/useAsync';
import { leadsService } from '@/services/leads';
import { tasksService } from '@/services/tasks';
import { TaskStatus } from '@/types/domain';
import { isOpenLead } from '@/utils/leadFollowUp';

/** Open = still somebody's to do. Done and cancelled tasks are history, not holdings. */
const CLOSED_TASK = new Set<string>([TaskStatus.DONE, TaskStatus.CANCELED]);

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * What a member still holds on this client, shown before they are removed.
 *
 * Removing somebody keeps their history but does not hand their work on: a
 * live task step or an open lead stays assigned to a person who can no longer
 * act, and nothing tells the team. The API has no "work held by" endpoint, so
 * this reads the two lists that filter by `assignedToId` (tasks include the
 * steps somebody has reached). Reviews they are the approver of are not
 * filterable and are not counted here.
 */
export function MemberHoldingsNotice({ companyId, userId, canSeeLeads }: { companyId: string; userId: string; canSeeLeads: boolean }) {
  const tasks = useAsync(() => tasksService.list(companyId, { assignedToId: userId }), [companyId, userId], {
    // Its own prefix: a one-off check in a dialog, never one of the synced list keys (syncPolicy.ts).
    queryKey: ['member-holdings', companyId, userId, 'tasks'],
  });
  const leads = useAsync(() => leadsService.list(companyId, { assignedToId: userId }), [companyId, userId], {
    queryKey: ['member-holdings', companyId, userId, 'leads'],
    enabled: canSeeLeads,
  });

  if (tasks.loading || (canSeeLeads && leads.loading)) return <p className="muted">Checking what they are working on…</p>;
  if (tasks.error || (canSeeLeads && leads.error)) {
    return <p className="muted">Their open work could not be checked. Tasks and leads assigned to them stay assigned to them.</p>;
  }

  const openTasks = (tasks.data ?? []).filter((task) => !CLOSED_TASK.has(task.status)).length;
  const openLeads = canSeeLeads ? (leads.data ?? []).filter(isOpenLead).length : 0;

  if (openTasks === 0 && openLeads === 0) {
    return <p className="muted">They have no open task{canSeeLeads ? ' or lead' : ''} on this client.</p>;
  }

  const held = [openTasks ? plural(openTasks, 'open task', 'open tasks') : null, openLeads ? plural(openLeads, 'open lead', 'open leads') : null]
    .filter(Boolean)
    .join(' and ');

  return (
    <div className="review-note review-note--inline" role="status">
      <div>
        <p className="review-note__title">{held} assigned to them</p>
        <p>These stay assigned to them after removal, with nobody able to move them on. Reassign them first, from each task and lead.</p>
      </div>
    </div>
  );
}
