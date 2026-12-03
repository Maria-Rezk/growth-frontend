import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { RequireCompany } from '@/components/layout/RequireCompany';
import { PageHeader, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, Select, Textarea } from '@/components/ui/Fields';
import { ErrorState, RecordNotFound } from '@/components/ui/State';
import { RoleGate } from '@/components/domain/RoleGate';
import { StatusBadge } from '@/components/domain/StatusBadges';
import { Timeline } from '@/components/domain/Timeline';
import { ReviewNoteBanner, TaskReviewPanel } from '@/components/domain/TaskReviewPanel';
import { AttachmentsPanel } from '@/components/domain/AttachmentsPanel';
import { Badge } from '@/components/ui/Badge';
import { TaskModal } from '@/components/domain/TaskFormModal';
import { TaskTypeChips } from '@/components/domain/TaskTypes';
import { appRoutes } from '@/config/appRoutes';
import { errorCode, isRecordUnavailable } from '@/lib/http';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { useTaskActor } from '@/hooks/useTaskActor';
import { tasksService } from '@/services/tasks';
import { MY_WORK_KEY, queryKeys } from '@/lib/queryClient';
import { useAssignableMembers } from '@/hooks/useAssignableMembers';
import { formatDateTime, humanize } from '@/utils/format';
import { isOverdue } from '@/utils/workflow';
import { approverIsInactive, canCancelTask, isInReview, statusOptionsFor, userLabel } from '@/utils/taskReview';
import { TaskReviewErrorCode, TaskStatus, type TaskActivityLog, type TaskComment } from '@/types/domain';
import { TaskStepTimeline } from '@/components/domain/TaskPeople';
import { formatDuration, isStepFlow, liveStep, stepPosition } from '@/utils/taskSteps';
import { useLocale } from '@/context/LocaleContext';
import type { AppLanguage } from '@/i18n/messages';
import { readAssigneeChanges, taskRoleLabel } from '@/utils/taskAssignees';
import { DetailSkeleton } from '@/components/ui/Skeleton';
import { attachmentsService } from '@/services/attachments';
import { attachmentActivityTitle } from '@/utils/attachmentActivity';
import type { Attachment, TaskAssignee } from '@/types/domain';

export function TaskDetailPage() {
  const { taskId = '' } = useParams();
  return <RequireCompany>{(companyId) => <TaskDetailInner companyId={companyId} taskId={taskId} />}</RequireCompany>;
}

function TaskDetailInner({ companyId, taskId }: { companyId: string; taskId: string }) {
  // My work lives outside the client namespace: without it, a task started or closed here still read "To do / Start" there (UX-02).
  const tasksPrefix = [['companies', companyId, 'tasks'], queryKeys.task(companyId, taskId), MY_WORK_KEY];

  const task = useAsync(() => tasksService.get(companyId, taskId), [companyId, taskId], { queryKey: queryKeys.task(companyId, taskId) });
  const comments = useAsync(() => tasksService.comments(companyId, taskId), [companyId, taskId], { queryKey: queryKeys.taskComments(companyId, taskId) });
  const logs = useAsync(() => tasksService.activityLogs(companyId, taskId), [companyId, taskId], { queryKey: queryKeys.taskLogs(companyId, taskId) });
  // The attachment rows name what was added from this list. Same key as the Attachments card, so it is one request, shared.
  const attachments = useAsync(
    () => attachmentsService.list(companyId, { entityType: 'TASK', entityId: taskId }),
    [companyId, taskId],
    { queryKey: queryKeys.attachments(companyId, 'TASK', taskId) },
  );
  const members = useAssignableMembers(companyId);

  const setStatus = useMutation(tasksService.setStatus, { invalidateKeys: tasksPrefix });
  // Was a bare service call — no pending state, errors swallowed, and a double
  // click filed the comment twice.
  const addCommentMutation = useMutation(tasksService.addComment);
  // 409 NOT_A_DRAFT: it was published (or discarded) from somewhere else. Reload rather than retry.
  const staleDraft = (error: unknown) => {
    if (errorCode(error) === TaskReviewErrorCode.NOT_A_DRAFT) void task.refetch();
  };
  const publishDraft = useMutation(tasksService.publishDraft, { invalidateKeys: tasksPrefix, onError: staleDraft });
  const discardDraft = useMutation(tasksService.discardDraft, { invalidateKeys: tasksPrefix, onError: staleDraft });
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);

  const [comment, setComment] = useState('');
  const actor = useTaskActor();
  const actorId = actor.userId;
  const confirm = useConfirm();
  const { lang } = useLocale();

  if (task.loading) return <DetailSkeleton />;
  if (isRecordUnavailable(task.errorStatus)) return <RecordNotFound title="Task not found" backTo={appRoutes.tasks} backLabel="Back to tasks" />;
  if (task.error || !task.data) return <ErrorState message={task.error ?? 'Task not found.'} onRetry={task.refetch} />;

  const current = task.data;
  const overdue = isOverdue(current.dueDate) && current.status !== TaskStatus.DONE && current.status !== TaskStatus.CANCELED;
  const inReview = isInReview(current);
  const flow = isStepFlow(current);
  const live = flow ? liveStep(current) : null;
  // PO-02: Cancel for the creator, the assigner roles and admins; Done only through Approve when there is an approver.
  const canCancel = canCancelTask(current, actor);
  const statusOptions = statusOptionsFor(current, { canCancel });

  const resolveName = (id?: string | null) => {
    if (!id) return 'Unassigned';
    const match = (members.data ?? []).find((x) => x.userId === id);
    if (match) return match.user?.fullName ?? match.user?.email ?? match.userId;
    return members.loading ? '…' : 'Unknown member';
  };

  const changeStatus = async (status: TaskStatus) => {
    const result = await setStatus.mutate(companyId, taskId, status);
    if (result) {
      task.setData(result);
      toast.success(`Task moved to ${humanize(result.status)}.`);
      await logs.refetch();
    }
  };

  const onPublish = async () => {
    const result = await publishDraft.mutate(companyId, taskId);
    if (result) {
      task.setData(result);
      toast.success('Published. Everybody on it has been told.');
      await logs.refetch();
    }
  };

  const onDiscard = async () => {
    const ok = await confirm({
      title: 'Discard this draft?',
      message: 'It is deleted for good. Nobody has been told about it.',
      confirmLabel: 'Discard draft',
      tone: 'danger',
    });
    if (!ok) return;
    const done = await discardDraft.mutate(companyId, taskId);
    if (done !== null) {
      toast.success('Draft discarded.');
      navigate(`${appRoutes.tasks}?scope=drafts`);
    }
  };

  const addComment = async (event: FormEvent) => {
    event.preventDefault();
    const body = comment.trim();
    if (!body) return;
    const created = await addCommentMutation.mutate(companyId, taskId, body);
    if (created) {
      setComment('');
      await comments.refetch();
    }
  };

  return (
    <>
      <PageHeader
        title={current.title}
        subtitle="Task detail, collaboration and activity log."
        back={{ to: appRoutes.tasks, label: 'Back to tasks' }}
      />

      {editing ? (
        <TaskModal
          key={current.id}
          open
          companyId={companyId}
          members={members.data ?? []}
          task={current}
          onClose={() => setEditing(false)}
          onSaved={(saved) => { task.setData(saved); void logs.refetch(); }}
        />
      ) : null}

      <div className="detail-grid">
        <section className="detail-main">
          {current.isDraft ? (
            <Card className="draft-banner">
              <div className="content-card__body stack-list">
                <p><Badge tone="neutral">Draft</Badge> Only you can see this. Nobody has been told, and it cannot change status until it is published.</p>
                <div className="button-row">
                  <RoleGate permission="tasks:edit">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={publishDraft.loading || discardDraft.loading}>Edit draft</Button>
                  </RoleGate>
                  <Button size="sm" onClick={() => void onPublish()} loading={publishDraft.loading} disabled={discardDraft.loading}>Publish</Button>
                  <Button size="sm" variant="ghost" onClick={() => void onDiscard()} loading={discardDraft.loading} disabled={publishDraft.loading}>Discard draft</Button>
                </div>
                {publishDraft.error || discardDraft.error ? <p className="error-box" role="alert">{publishDraft.error ?? discardDraft.error}</p> : null}
              </div>
            </Card>
          ) : null}
          <ReviewNoteBanner task={current} />

          <Card>
            <CardHeader
              title="Task"
              action={(
                <span className="button-row">
                  <RoleGate permission="tasks:edit">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
                  </RoleGate>
                  <StatusBadge value={current.status} />
                </span>
              )}
            />
            <div className="content-card__body">
              <p className="pre-wrap">{current.description || 'No description.'}</p>
              <div className="key-values">
                <div><span>Priority</span><strong><StatusBadge value={current.priority} /></strong></div>
                <div><span>Type</span><strong><TaskTypeChips task={current} /></strong></div>
                {current.sequence ? <div><span>Stage on post</span><strong>{current.sequence}</strong></div> : null}
                {flow ? (
                  <div>
                    <span>Now with</span>
                    <strong>
                      {live
                        ? <>{withNow(live.assignees).map((person) => userLabel(person.user, resolveName(person.userId))).join(', ')} <span className="muted">· step {stepPosition(current, live).index} of {stepPosition(current, live).count}</span></>
                        : current.status === TaskStatus.DONE ? 'Every step is done' : 'Nobody'}
                    </strong>
                  </div>
                ) : (
                  <>
                    <div><span>Assignee</span><strong>{current.assignedToId ? userLabel(current.assignedTo, resolveName(current.assignedToId)) : 'Unassigned'}</strong></div>
                    <div>
                      <span>Approver</span>
                      <strong>
                        {current.approverId ? userLabel(current.approver, resolveName(current.approverId)) : <Badge tone="warning">Needs an approver</Badge>}
                        {approverIsInactive(current) ? <> <Badge tone="danger">Deactivated</Badge></> : null}
                      </strong>
                    </div>
                  </>
                )}
                {current.startedAt ? <div><span>Started</span><strong>{formatDateTime(current.startedAt)}</strong></div> : null}
                <div>
                  <span>{overdue ? 'Overdue' : 'Due'}</span>
                  <strong className={overdue ? 'danger-text' : undefined}>{formatDateTime(current.dueDate)}</strong>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Comments" />
            <div className="content-card__body stack-list">
              <CommentsList
                loading={comments.loading}
                error={comments.error}
                data={comments.data}
                onRetry={comments.refetch}
                resolveName={resolveName}
                currentUserId={actorId}
              />

              <form className="inline-form" onSubmit={addComment}>
                <Textarea
                  aria-label="Comment"
                  rows={3}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Add a comment…"
                />
                <Button type="submit" loading={addCommentMutation.loading} disabled={!comment.trim()}>Send</Button>
              </form>
              {addCommentMutation.error ? <p className="error-box" role="alert">{addCommentMutation.error}</p> : null}
            </div>
          </Card>
        </section>

        <aside className="detail-side">
          {current.isDraft ? null : (
            <TaskReviewPanel
              companyId={companyId}
              task={current}
              members={members.data ?? []}
              membersLoading={members.loading}
              onTask={task.setData}
              onActivity={() => void logs.refetch()}
            />
          )}

          <Card>
            <CardHeader title="Status" />
            <div className="content-card__body">
              {current.isDraft ? <p className="muted">Publish this draft to start moving it through the board.</p> : (
              <RoleGate permission="tasks:manage" fallback={<p className="muted">Your role cannot change task status.</p>}>
                {/*
                  `IN_REVIEW` is not on offer in either direction: the status
                  endpoint answers 409 REVIEW_ACTIONS_ONLY. While the task is in
                  review the status is read-only and the review card above owns
                  the verdict; the one status still allowed from here is Cancel.
                */}
                {flow || inReview ? (
                  <div className="stack-list">
                    <p className="muted">
                      {flow
                        ? current.status === TaskStatus.DONE
                          ? 'Every step is done. This task is closed.'
                          : current.status === TaskStatus.CANCELED
                            ? 'This task was cancelled.'
                            : `This task moves step by step: each person starts and submits their own step from the Current step card.${canCancel ? ' Only cancelling is done from here.' : ''}`
                        : <>In review — waiting on {userLabel(current.approver, 'an approver')}. Approve or request changes from the review card.</>}
                    </p>
                    {current.status === TaskStatus.CANCELED || current.status === TaskStatus.DONE || !canCancel ? null : (
                    <Button
                      variant="danger"
                      size="sm"
                      loading={setStatus.loading}
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Cancel this task?',
                          message: flow
                            ? 'Every remaining step stops and nobody else is told it is their turn. The task and its history are kept, marked Canceled.'
                            : `It leaves ${userLabel(current.approver, 'the approver')}'s queue and the waiting clock is cleared. The task is kept, marked Canceled.`,
                          confirmLabel: 'Cancel task',
                          cancelLabel: 'Keep it',
                          tone: 'danger',
                        });
                        if (ok) void changeStatus(TaskStatus.CANCELED);
                      }}
                    >
                      Cancel task
                    </Button>
                    )}
                  </div>
                ) : (
                  <Field
                    label="Status"
                    htmlFor="task-status"
                    hint={current.approverId && current.status !== TaskStatus.DONE
                      ? `Done comes from ${userLabel(current.approver, 'the approver')}’s approval: use “Submit for review” when the work is ready.`
                      : 'Review is entered with “Submit for review”, not from here.'}
                  >
                    <Select
                      id="task-status"
                      value={current.status}
                      disabled={setStatus.loading}
                      onChange={(event) => changeStatus(event.target.value as TaskStatus)}
                    >
                      {statusOptions.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}
                    </Select>
                  </Field>
                )}
                {setStatus.error ? <p className="error-box" role="alert">{setStatus.error}</p> : null}
              </RoleGate>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title={flow ? 'Steps' : 'People'}
              action={(
                <RoleGate permission="tasks:edit">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>{flow ? 'Edit steps' : 'Edit people'}</Button>
                </RoleGate>
              )}
            />
            <div className="content-card__body">
              <TaskStepTimeline task={current} resolveName={resolveName} />
            </div>
          </Card>

          <AttachmentsPanel
            companyId={companyId}
            parent={{ entityType: 'TASK', entityId: taskId }}
            subtitle="Briefs, drafts, exports — anyone on the task can add or open them."
            onChanged={() => void logs.refetch()}
          />

          <Card>
            <CardHeader title="Activity" />
            <div className="content-card__body">
              {logs.error ? (
                <ErrorState message={logs.error} onRetry={logs.refetch} />
              ) : (
                <Timeline
                  items={(logs.data ?? []).map((item) => ({ id: item.id, ...describeActivity(item, resolveName, lang, attachments.data ?? []), createdAt: item.createdAt }))}
                  empty={logs.loading ? 'Loading activity…' : 'No activity yet.'}
                />
              )}
            </div>
          </Card>
        </aside>
      </div>
    </>
  );
}

/** Who the task is with now: the people on the live step still working; everybody on it once all have handed in. */
function withNow(people: readonly TaskAssignee[]): readonly TaskAssignee[] {
  const working = people.filter((person) => person.status === 'TODO' || person.status === 'IN_PROGRESS');
  return working.length ? working : people;
}

/**
 * The audit trail in words. The review rows carry who approved and what they
 * said, which is the whole point of recording them — "Approved by Omar" as a
 * row, not a comment somebody has to scroll for.
 */
function describeActivity(
  log: TaskActivityLog,
  resolveName: (id?: string | null) => string,
  lang: AppLanguage,
  attachments: readonly Attachment[],
): { title: string; body?: string } {
  const meta = (log.metadata ?? {}) as Record<string, unknown>;
  const approver = typeof meta.approverId === 'string' ? resolveName(meta.approverId) : null;
  const stepUser = typeof meta.stepUserId === 'string' ? resolveName(meta.stepUserId) : null;
  const stepNo = typeof meta.stepOrder === 'number' ? meta.stepOrder : null;
  const onStep = stepNo ? ` on step ${stepNo}` : '';
  switch (log.action) {
    // One person on a shared step handed in their part (parallel-steps guide 1.7).
    case 'STEP_WORK_SUBMITTED': {
      const count = typeof meta.submittedCount === 'number' && typeof meta.assigneeCount === 'number' ? `${meta.submittedCount} of ${meta.assigneeCount} submitted` : undefined;
      const worked = typeof meta.workSeconds === 'number' && meta.workSeconds >= 60 ? `worked ${formatDuration(meta.workSeconds * 1000)}` : undefined;
      return { title: `${stepUser ?? 'Somebody'} handed in their part${onStep}`, body: [count, worked].filter(Boolean).join(' · ') || undefined };
    }
    case 'STEP_COMPLETED':
      return { title: stepNo ? `Step ${stepNo} finished` : 'Step finished' };
    case 'STATUS_CHANGED':
      if (stepUser && meta.toStatus === 'IN_PROGRESS') return { title: `${stepUser} started their part${onStep}` };
      return { title: typeof meta.toStatus === 'string' ? `Moved to ${humanize(meta.toStatus)}` : 'Status changed' };
    case 'TASK_SUBMITTED_FOR_REVIEW':
      return { title: stepNo ? `Step ${stepNo} submitted for review` : 'Submitted for review', body: approver ? `Waiting on ${approver}` : undefined };
    case 'TASK_APPROVED':
      return { title: approver ? `Approved by ${approver}` : 'Approved' };
    case 'TASK_CHANGES_REQUESTED': {
      // `reopenedUserIds`: who was sent back on a shared step.
      const reopened = Array.isArray(meta.reopenedUserIds) ? meta.reopenedUserIds.filter((id): id is string => typeof id === 'string').map((id) => resolveName(id)) : [];
      const sentBack = reopened.length ? `Sent back to ${reopened.join(', ')}` : undefined;
      return {
        title: approver ? `Changes requested by ${approver}` : 'Changes requested',
        body: [sentBack, typeof meta.note === 'string' ? meta.note : undefined].filter(Boolean).join(' — ') || undefined,
      };
    }
    case 'TASK_APPROVER_CHANGED':
      return {
        title: 'Approver changed',
        body: `${typeof meta.from === 'string' ? resolveName(meta.from) : 'Nobody'} → ${typeof meta.to === 'string' ? resolveName(meta.to) : 'Nobody'}`,
      };
    case 'ASSIGNEES_CHANGED': {
      const { added, removed } = readAssigneeChanges(meta);
      const list = (rows: typeof added) => rows.map((row) => `${resolveName(row.userId)} (${taskRoleLabel(row.role, lang)})`).join(', ');
      const parts = [added.length ? `Added ${list(added)}` : null, removed.length ? `Removed ${list(removed)}` : null].filter(Boolean);
      return { title: 'People changed', body: parts.length ? parts.join(' · ') : undefined };
    }
    case 'ATTACHMENT_ADDED':
    case 'ATTACHMENT_REMOVED':
      // Named from the task's attachment list; never the URL or a note's text.
      return { title: attachmentActivityTitle(log.action, meta, attachments) };
    case 'CREATED':
    case 'TASK_CREATED':
      return {
        title: 'Created',
        body: approver ? `Approver: ${approver}${meta.approverResolvedFromMatrix ? ' (from the responsibility matrix)' : ''}` : undefined,
      };
    default:
      return { title: humanize(log.action) };
  }
}

/** Previously `comments.data?.map()` with no empty and no error branch. */
function CommentsList({
  loading,
  error,
  data,
  onRetry,
  resolveName,
  currentUserId,
}: {
  loading: boolean;
  error: string | null;
  data: TaskComment[] | null;
  onRetry: () => void;
  /** Members lookup, for the common case where the API sends an author id and no object. */
  resolveName: (id?: string | null) => string;
  currentUserId: string | null;
}) {
  if (loading) return <p className="muted">Loading comments…</p>;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!data?.length) return <p className="muted">No comments yet.</p>;

  const authorName = (item: TaskComment) => {
    if (item.authorId && item.authorId === currentUserId) return 'You';
    return item.author?.fullName ?? item.author?.email ?? (item.authorId ? resolveName(item.authorId) : 'Team member');
  };

  return (
    <>
      {data.map((item) => (
        <div className="comment" key={item.id}>
          <strong>{authorName(item)}</strong>
          <p className="pre-wrap">{item.body || <span className="muted">(empty comment)</span>}</p>
          <time>{formatDateTime(item.createdAt)}</time>
        </div>
      ))}
    </>
  );
}
