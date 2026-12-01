import { isWithinAgencyDays } from '@/utils/agencyTime';
import { isOpenLead } from '@/utils/leadFollowUp';
import { isOverdue } from '@/utils/workflow';
import { TaskStatus, type ContentPost, type Lead, type Task } from '@/types/domain';

/*
  The conditions a dashboard tile's link brings to a list page, applied to
  the rows that page fetched. Each mirrors the API rule behind the tile it
  comes from (see kpiLinks.ts), so the list and the number agree.
*/

/** `overdue`: past due now. `period`: due inside the dashboard's From–To range. */
export type DueRule = '' | 'overdue' | 'period';

/** Work someone is still expected to complete — the API's TODO | IN_PROGRESS | IN_REVIEW | BLOCKED. */
export function isOpenTask(task: Pick<Task, 'status'>): boolean {
  return task.status !== TaskStatus.DONE && task.status !== TaskStatus.CANCELED;
}

/**
 * `lead` is the task's lead (`assignedToId`), which is what the dashboard's
 * employee filter counts. The API's own `assignedToId` list filter also
 * matches step assignees, so it only narrows the request; this makes the
 * match exact.
 */
export function matchesTaskDrillDown(
  task: Pick<Task, 'status' | 'dueDate' | 'assignedToId'>,
  rule: { due: DueRule; dueFrom: string; dueTo: string; lead: string },
): boolean {
  if (rule.lead && task.assignedToId !== rule.lead) return false;
  if (rule.due === 'overdue') return isOpenTask(task) && isOverdue(task.dueDate);
  if (rule.due === 'period') return isOpenTask(task) && isWithinAgencyDays(task.dueDate, rule.dueFrom, rule.dueTo);
  return true;
}

/**
 * Lead follow-ups. Open means anything but WON or LOST, as on the server.
 * `period` keeps follow-ups already past earlier in the range: the dashboard's
 * "Follow-ups today" counts the whole day, so a 09:00 call missed at 15:00 is
 * both today's and overdue — unlike the Leads page's own "Due today" tile,
 * which starts from now.
 */
export function matchesLeadFollowUp(
  lead: Pick<Lead, 'status' | 'nextFollowUpAt'>,
  rule: { due: Exclude<DueRule, ''>; dueFrom: string; dueTo: string },
  now: number = Date.now(),
): boolean {
  if (!isOpenLead(lead) || !lead.nextFollowUpAt) return false;
  if (rule.due === 'overdue') {
    const time = new Date(lead.nextFollowUpAt).getTime();
    return Number.isFinite(time) && time < now;
  }
  return isWithinAgencyDays(lead.nextFollowUpAt, rule.dueFrom, rule.dueTo);
}

/** Posts by their author — what the dashboard's employee filter means for "Waiting on clients". */
export function matchesPostAuthor(post: Pick<ContentPost, 'createdById'>, createdBy: string): boolean {
  return !createdBy || post.createdById === createdBy;
}
