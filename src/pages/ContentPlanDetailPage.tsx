import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { RequireCompany } from '@/components/layout/RequireCompany';
import { RoleGate } from '@/components/domain/RoleGate';
import { StatusBadge } from '@/components/domain/StatusBadges';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHeader, PageHeader } from '@/components/ui/Card';
import { DetailSkeleton, ListSkeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState, RecordNotFound } from '@/components/ui/State';
import { PlusIcon } from '@/components/ui/icons';
import { appRoutes } from '@/config/appRoutes';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { usePermission } from '@/hooks/usePermission';
import { useConfirm, type ConfirmOptions } from '@/components/ui/ConfirmDialog';
import { queryKeys } from '@/lib/queryClient';
import { contentService } from '@/services/content';
import { PlanFormModal } from '@/pages/ContentPlansPage';
import { PostFormModal } from '@/pages/PostsPage';
import { ContentPlanStatus, PostStatus, type ContentPlan, type ContentPost } from '@/types/domain';
import { formatDateTime, humanize } from '@/utils/format';
import { PLAN_STATUSES, PLAN_TRANSITIONS, POST_STATUSES_ALL, nextPlanStatuses, planStatusOf, visibleToViewer } from '@/utils/workflow';
import { useClientView } from '@/hooks/useClientView';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Statuses that count as delivered for a plan: the client has said yes, or it is live. */
const DELIVERED = new Set<string>([PostStatus.APPROVED, PostStatus.SCHEDULED, PostStatus.PUBLISHED]);

/**
 * A month's plan: its posts, how far along they are, and the next one to
 * add. Plans were rows with a "View posts" link that dropped the plan on
 * the way to the posts page; this is the page that link meant.
 */
export function ContentPlanDetailPage() {
  const { planId = '' } = useParams();
  return <RequireCompany>{(companyId) => <PlanDetailInner companyId={companyId} planId={planId} />}</RequireCompany>;
}

function PlanDetailInner({ companyId, planId }: { companyId: string; planId: string }) {
  const plans = useAsync(() => contentService.listPlans(companyId), [companyId], { queryKey: queryKeys.contentPlans(companyId) });
  const posts = useAsync(() => contentService.listPosts(companyId), [companyId], { queryKey: queryKeys.posts(companyId) });
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const plan = useMemo(() => (plans.data ?? []).find((item) => item.id === planId) ?? null, [planId, plans.data]);
  // Plain filters, not memos: a status that changed in place must show.
  const { isClient } = useClientView();
  const planPosts = visibleToViewer(posts.data ?? [], isClient).filter((post) => post.contentPlanId === planId);
  const byStatus = POST_STATUSES_ALL.map((status) => ({ status, posts: planPosts.filter((post) => post.status === status) })).filter((group) => group.posts.length);
  const delivered = planPosts.filter((post) => DELIVERED.has(post.status)).length;
  const published = planPosts.filter((post) => post.status === PostStatus.PUBLISHED).length;
  const waitingClient = planPosts.filter((post) => post.status === PostStatus.READY_FOR_CLIENT).length;

  if (plans.loading) return <DetailSkeleton />;
  if (plans.error) return <ErrorState message={plans.error} onRetry={plans.refetch} />;
  if (!plan) return <RecordNotFound title="Content plan not found" backTo={appRoutes.contentPlans} backLabel="Back to content plans" />;

  const period = plan.month ? `${MONTHS[plan.month - 1]} ${plan.year ?? ''}`.trim() : plan.year ? String(plan.year) : '';
  const goal = (plan as { goal?: string }).goal;

  return (
    <>
      <PageHeader
        title={plan.title}
        subtitle={[period, goal].filter(Boolean).join(' · ') || 'Content plan'}
        back={{ to: appRoutes.contentPlans, label: 'Back to content plans' }}
        action={(
          <span className="button-row">
            <RoleGate permission="plans:manage">
              <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)}>Edit plan</Button>
            </RoleGate>
            <RoleGate permission="posts:create">
              <Button size="sm" onClick={() => setCreateOpen(true)}><PlusIcon size={14} /> Add post</Button>
            </RoleGate>
          </span>
        )}
      />

      <PlanStatusCard plan={plan} companyId={companyId} isClient={isClient} />

      <div className="stat-grid stat-grid--3">
        <Tile label="Posts in plan" value={planPosts.length} helper={`${delivered} approved or later`} />
        <Tile label="Published" value={published} helper={planPosts.length ? `${Math.round((published / planPosts.length) * 100)}% of the plan` : 'Nothing yet'} />
        <Tile label="Waiting on client" value={waitingClient} helper="Sent for approval, no answer yet." />
      </div>

      {planPosts.length ? (
        <div className="plan-progress" role="img" aria-label={`${delivered} of ${planPosts.length} posts delivered`}>
          <span className="plan-progress__fill" style={{ width: `${(delivered / planPosts.length) * 100}%` }} />
        </div>
      ) : null}

      <Card>
        <CardHeader title="Posts" subtitle="Grouped by where each one sits in the workflow." />
        <div className="content-card__body">
          {posts.loading ? <ListSkeleton rows={4} /> : null}
          {posts.error ? <ErrorState message={posts.error} onRetry={posts.refetch} /> : null}
          {posts.data && planPosts.length === 0 ? (
            <EmptyState
              title="No posts in this plan yet"
              description="Add the first post here, or generate the month in the AI studio and apply it to this plan."
              action={<RoleGate permission="posts:create"><span className="button-row"><Button size="sm" onClick={() => setCreateOpen(true)}>Add the first post</Button><ButtonLink to="/ai-studio" variant="secondary" size="sm">Open AI studio</ButtonLink></span></RoleGate>}
            />
          ) : null}
          {byStatus.map((group) => (
            <div key={group.status} className="plan-group">
              <p className="eyebrow"><StatusBadge value={group.status} /> <span className="muted">{group.posts.length}</span></p>
              {group.posts.map((post: ContentPost) => (
                <div className="list-row" key={post.id}>
                  <div>
                    <Link className="table-link" to={appRoutes.post(post.id)}>{post.title}</Link>
                    <p className="muted">{[post.platform, post.contentType].filter(Boolean).map((v) => humanize(v)).join(' · ')}{post.scheduledAt ? ` · ${formatDateTime(post.scheduledAt)}` : ''}</p>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Card>

      <PlanFormModal key={`${plan.id}-${plan.title}-${plan.goal ?? ''}-${plan.month}-${plan.year}`} open={editOpen} companyId={companyId} plan={plan} onClose={() => setEditOpen(false)} />
      <PostFormModal open={createOpen} companyId={companyId} onClose={() => setCreateOpen(false)} planId={planId} onCreated={() => void posts.refetch()} />
    </>
  );
}

/** The button for each move, named for what it means rather than the status it lands on. */
function moveLabel(from: ContentPlanStatus, to: ContentPlanStatus): string {
  switch (to) {
    case ContentPlanStatus.INTERNAL_REVIEW:
      return from === ContentPlanStatus.DRAFT ? 'Send to internal review' : 'Back to internal review';
    case ContentPlanStatus.CLIENT_REVIEW:
      return from === ContentPlanStatus.APPROVED ? 'Back to client review' : 'Share with the client';
    case ContentPlanStatus.APPROVED:
      return 'Record client approval';
    case ContentPlanStatus.DRAFT:
      return from === ContentPlanStatus.ARCHIVED ? 'Reopen as draft' : 'Back to draft';
    case ContentPlanStatus.ARCHIVED:
      return 'Archive';
    default:
      return humanize(to);
  }
}

/** The statuses that mean "with the client": waiting for their answer, or agreed (PO-04). */
const WITH_CLIENT = new Set<ContentPlanStatus>([ContentPlanStatus.CLIENT_REVIEW, ContentPlanStatus.APPROVED]);

/*
  A second look for the moves that change what the plan says to the client:
  sharing it, recording their approval, archiving it, taking it back. Each
  message says what the status records. None promises what the client can or
  cannot open: that is decided by the API, not by this page.
*/
function confirmationFor(from: ContentPlanStatus, to: ContentPlanStatus, title: string): ConfirmOptions | null {
  if (to === ContentPlanStatus.CLIENT_REVIEW && from === ContentPlanStatus.INTERNAL_REVIEW) {
    return { title: 'Share this plan with the client?', message: <><strong>{title}</strong> moves to Client review: shared with the client and waiting for their answer.</>, confirmLabel: 'Share with the client', tone: 'primary' };
  }
  if (to === ContentPlanStatus.APPROVED) {
    return { title: 'Record client approval?', message: <>Record that the client agreed <strong>{title}</strong>. Its posts go ahead. Do this only once the client has said yes.</>, confirmLabel: 'Record approval', tone: 'primary' };
  }
  if (to === ContentPlanStatus.ARCHIVED) {
    return { title: 'Archive this plan?', message: <>{WITH_CLIENT.has(from) ? 'It is no longer waiting on, or agreed with, the client. ' : ''}The plan and its posts are kept; it can be reopened as a draft.</>, confirmLabel: 'Archive', tone: 'danger' };
  }
  if (WITH_CLIENT.has(from) && !WITH_CLIENT.has(to)) {
    return { title: 'Take this plan back from the client?', message: <><strong>{title}</strong> goes back to {humanize(to)} and is no longer marked as shared with the client, until it is shared again.</>, confirmLabel: moveLabel(from, to), tone: 'primary' };
  }
  return null;
}

/**
 * Where the plan stands, and — for whoever edits plans — where it may go next.
 *
 * PO-04 (approved 3 Dec 2026), partly implemented: the agency records the lifecycle along a fixed
 * map (`PLAN_TRANSITIONS`); there is no free status menu. The control is
 * offered to plan editors (`plans:manage`: Account Manager, Supporter, Social
 * Media Manager — exactly who the API lets change a plan today). Server-side
 * enforcement of the map: BE-09.
 *
 * Before moving, the plan is re-read: if somebody moved it meanwhile, nothing
 * is written and the page shows where it is now, so a move is never applied
 * from a status the plan no longer has.
 *
 * Interim, not the approved final workflow: the client has no plan action,
 * because there is no client plan-approval endpoint. "Record client approval"
 * records a yes the client gave elsewhere. It uses the existing plan update
 * endpoint and the existing plan-editor permission (`plans:manage`) — no new
 * permission — but the button itself is new here: before, plan status had no
 * control in the UI. Who may record it is PO-12, still pending. Hiding these buttons from other roles
 * is guidance, not a permission; the API decides what is allowed. The client
 * portal's plan pages are unchanged by this card.
 */
function PlanStatusCard({ plan, companyId, isClient }: { plan: ContentPlan; companyId: string; isClient: boolean }) {
  const status = planStatusOf(plan);
  const current = PLAN_STATUSES.find((item) => item.status === status);
  const confirm = useConfirm();
  const canMove = usePermission('plans:manage') && !isClient;
  const [pending, setPending] = useState<ContentPlanStatus | null>(null);
  const move = useMutation(contentService.updatePlan, { invalidateKeys: [queryKeys.contentPlans(companyId)] });
  const queryClient = useQueryClient();

  const moveTo = async (to: ContentPlanStatus) => {
    const question = confirmationFor(status, to, plan.title);
    if (question && !(await confirm(question))) return;
    setPending(to);
    try {
      const fresh = await contentService.getPlan(companyId, plan.id).catch(() => null);
      if (fresh && planStatusOf(fresh) !== status) {
        toast.error(`This plan was moved to ${humanize(planStatusOf(fresh))} meanwhile. Nothing was changed.`);
        await queryClient.invalidateQueries({ queryKey: queryKeys.contentPlans(companyId) });
        return;
      }
      const updated = await move.mutate(companyId, plan.id, { status: to });
      if (updated) toast.success(`Plan moved to ${humanize(planStatusOf(updated))}.`);
    } finally {
      setPending(null);
    }
  };

  const moves = canMove ? nextPlanStatuses(plan) : [];

  return (
    <Card>
      <CardHeader title="Plan status" action={<StatusBadge value={status} />} />
      <div className="content-card__body stack-list">
        <p className="muted">{current?.description}</p>
        {moves.length ? (
          <div className="button-row" role="group" aria-label="Move this plan">
            {moves.map((to) => (
              <Button
                key={to}
                size="sm"
                variant={to === ContentPlanStatus.ARCHIVED ? 'ghost' : PLAN_TRANSITIONS[status][0] === to ? 'primary' : 'secondary'}
                loading={pending === to}
                disabled={pending !== null}
                onClick={() => void moveTo(to)}
              >
                {moveLabel(status, to)}
              </Button>
            ))}
          </div>
        ) : null}
        {move.error ? <p className="error-box" role="alert">{move.error}</p> : null}
      </div>
    </Card>
  );
}

function Tile({ label, value, helper }: { label: string; value: number; helper: string }) {
  return (
    <Card className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <p>{helper}</p>
    </Card>
  );
}
