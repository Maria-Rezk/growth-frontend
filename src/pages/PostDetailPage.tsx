import { FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { appRoutes } from '@/config/appRoutes';
import { RequireCompany } from '@/components/layout/RequireCompany';
import { PageHeader, Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/Fields';
import { EmptyState, ErrorState, RecordNotFound } from '@/components/ui/State';
import { Badge } from '@/components/ui/Badge';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { RoleGate } from '@/components/domain/RoleGate';
import { StatusBadge } from '@/components/domain/StatusBadges';
import { Timeline } from '@/components/domain/Timeline';
import { AttachmentsPanel } from '@/components/domain/AttachmentsPanel';
import { PostAssetsPanel } from '@/components/domain/PostAssetsPanel';
import { PostWorkPanel } from '@/components/domain/PostWorkPanel';
import { PostContentEditor } from '@/components/domain/PostContentEditor';
import { WorkflowStepper } from '@/components/domain/WorkflowStepper';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { hasFormDraft, scopeDraftKey } from '@/hooks/useFormDraft';
import { useAuth } from '@/context/AuthContext';
import { useClientView } from '@/hooks/useClientView';
import { useCan, usePermission } from '@/hooks/usePermission';
import { contentService } from '@/services/content';
import { errorCode, isRecordUnavailable } from '@/lib/http';
import { queryKeys } from '@/lib/queryClient';
import { formatDateTime, fromInputDateTime, humanize } from '@/utils/format';
import { isHiddenFromClient, postActionsFor } from '@/utils/workflow';
import { PostReviewErrorCode, PostStatus } from '@/types/domain';
import { DetailSkeleton } from '@/components/ui/Skeleton';

export function PostDetailPage() {
  const { postId = '' } = useParams();
  return <RequireCompany>{(companyId) => <PostDetailInner companyId={companyId} postId={postId} />}</RequireCompany>;
}

function PostDetailInner({ companyId, postId }: { companyId: string; postId: string }) {
  const { user } = useAuth();
  // Client-side people only (not an admin, not somebody who also holds an agency role) never see internal comments.
  const { isClient } = useClientView();
  // The signed approval trail is Account Manager / Social Media Manager only; asking anyone else is a 403.
  const canSeeHistory = usePermission('posts:history');
  const can = useCan();
  const confirm = useConfirm();

  const postsPrefix = [['companies', companyId, 'posts']];
  const post = useAsync(() => contentService.getPost(companyId, postId), [companyId, postId], { queryKey: queryKeys.post(companyId, postId) });
  const comments = useAsync(() => contentService.comments(companyId, postId), [companyId, postId], { queryKey: queryKeys.postComments(companyId, postId) });
  const logs = useAsync(() => contentService.approvalLogs(companyId, postId), [companyId, postId], { queryKey: queryKeys.postLogs(companyId, postId), enabled: canSeeHistory });

  // All mutations declared before any early return (rules of hooks).
  // 409 STAGES_OPEN is a gate, not a race: the refetch after the press brings the stages that are in the way.
  const [blockedByStages, setBlockedByStages] = useState(false);
  const submitReview = useMutation(contentService.submitReview, {
    invalidateKeys: postsPrefix,
    onSuccess: () => setBlockedByStages(false),
    onError: (error) => setBlockedByStages(errorCode(error) === PostReviewErrorCode.STAGES_OPEN),
  });
  const approve = useMutation(contentService.approve, { invalidateKeys: postsPrefix });
  const requestChanges = useMutation(contentService.requestChanges, { invalidateKeys: postsPrefix });
  const reject = useMutation(contentService.reject, { invalidateKeys: postsPrefix });
  const publish = useMutation(contentService.publish, { invalidateKeys: postsPrefix });
  const schedule = useMutation(contentService.updatePost, { invalidateKeys: postsPrefix });
  // A mutation, not a bare call: a failed send used to lose the comment silently,
  // and a double-click posted it twice.
  const postComment = useMutation(contentService.addComment);

  const [comment, setComment] = useState('');
  const [commentIsInternal, setCommentIsInternal] = useState(false);
  const [changeNote, setChangeNote] = useState('');
  const [publishedUrl, setPublishedUrl] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  // A refresh mid-edit would otherwise strand an unsaved caption behind a
  // button the person has to remember to click again — reopen the editor by
  // itself when there is a draft waiting for this post, for this person.
  const draftKey = scopeDraftKey(user?.id, `post-content:${postId}`);
  const [editing, setEditing] = useState(() => Boolean(draftKey && hasFormDraft(draftKey)));

  if (post.loading) return <DetailSkeleton />;
  // Clients get 404 (never 403) for posts still in preparation, so a client cannot tell "hidden" from "missing".
  // A 403 or 410 reads the same way, and so does a response that carries a hidden status.
  if (isClient && (isRecordUnavailable(post.errorStatus) || (post.data && isHiddenFromClient(post.data.status)))) {
    return <EmptyState title="This post is not available" description="It may still be in preparation. Your agency will send it when it is ready for you." />;
  }
  if (isRecordUnavailable(post.errorStatus)) return <RecordNotFound title="Post not found" backTo={appRoutes.posts} backLabel="Back to posts" />;
  if (post.error || !post.data) return <ErrorState message={post.error ?? 'Post not found.'} onRetry={post.refetch} />;

  const next = postActionsFor(post.data.status);
  // What applies in this status, and what this person is allowed to do about it.
  const showSubmit = next.submit && can('posts:submit');
  const showReview = next.review && can('posts:approve');
  const showPublish = next.publish && can('posts:publish');
  const showPlan = next.plan && can('posts:publish');
  const stages = post.data.stages ?? null;
  const stagesOpen = (stages?.open.length ?? 0) > 0;

  // Internal comments are filtered out for client roles.
  const visibleComments = (comments.data ?? []).filter((item) => !item.isInternal || !isClient);

  const reloadAll = async () => { await Promise.all([post.refetch(), comments.refetch(), canSeeHistory ? logs.refetch() : Promise.resolve()]); };

  const transition = async (action: 'submit' | 'approve' | 'changes' | 'reject' | 'publish') => {
    // Reject is terminal: the post is canceled and cannot be resubmitted. Asking for edits is the reversible choice.
    if (action === 'reject') {
      const ok = await confirm({
        title: 'Reject this post?',
        message: 'Rejecting is final. The post is canceled and cannot be sent back for approval. If it only needs edits, choose Request changes instead.',
        confirmLabel: 'Reject post',
        cancelLabel: 'Keep it',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (action === 'submit') await submitReview.mutate(companyId, postId);
    if (action === 'approve') await approve.mutate(companyId, postId);
    if (action === 'changes') await requestChanges.mutate(companyId, postId, changeNote);
    if (action === 'reject') await reject.mutate(companyId, postId, changeNote);
    if (action === 'publish') await publish.mutate(companyId, postId, publishedUrl);
    await reloadAll();
  };

  /*
    Sets the publish date only. It used to also send `status: SCHEDULED`,
    which is a status change dressed up as an edit — the workflow's status is
    owned by the approval operations, not by a PATCH. The date is planning
    metadata; the post moves to Published when someone publishes it.
  */
  const schedulePost = async () => {
    const result = await schedule.mutate(companyId, postId, {
      scheduledAt: fromInputDateTime(scheduleAt),
    });
    if (result) { post.setData(result); await reloadAll(); }
  };

  const addComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!comment.trim()) return;
    // Client roles can only ever post client-visible comments.
    const created = await postComment.mutate(companyId, postId, comment.trim(), isClient ? false : commentIsInternal);
    if (!created) return; // Keep the text so it can be sent again.
    setComment('');
    setCommentIsInternal(false);
    await comments.refetch();
  };

  return (
    <>
      <PageHeader
        title={post.data.title}
        subtitle="Caption, visual brief, assets, comments and approval decisions."
        back={{ to: appRoutes.posts, label: 'Back to posts' }}
      />

      <WorkflowStepper status={post.data.status} />

      <div className="detail-grid">
        <section className="detail-main">
          <Card className="content-card">
            <CardHeader
              title="Content package"
              action={(
                <span className="button-row">
                  {/* Editable until it is live; a published post is a record. */}
                  {!editing && post.data.status !== PostStatus.PUBLISHED && post.data.status !== PostStatus.CANCELED ? (
                    <RoleGate permission="posts:edit">
                      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Edit</Button>
                    </RoleGate>
                  ) : null}
                  <StatusBadge value={post.data.status} />
                </span>
              )}
            />
            <div className="content-card__body">
              {editing ? (
                <PostContentEditor
                  companyId={companyId}
                  post={post.data}
                  onSaved={(saved) => { post.setData(saved); setEditing(false); }}
                  onCancel={() => setEditing(false)}
                />
              ) : (
              <>
              {post.data.status === PostStatus.CHANGES_REQUESTED ? (
                <p className="review-note review-note--inline">
                  The client asked for changes — see their comment below, edit the content, then submit it again.
                </p>
              ) : null}
              <div className="content-meta-grid">
                <div><span>Platform</span><strong>{post.data.platform ?? '—'}</strong></div>
                <div><span>Format</span><strong>{post.data.contentType ?? '—'}</strong></div>
                <div><span>Scheduled</span><strong>{formatDateTime(post.data.scheduledAt)}</strong></div>
              </div>
              <hr />
              <h3>Caption</h3>
              <p className="pre-wrap">{post.data.caption || 'No caption yet.'}</p>
              <hr />
              <h3>Visual brief</h3>
              <p className="pre-wrap muted">{post.data.visualBrief || 'No visual brief.'}</p>
              </>
              )}
            </div>
          </Card>

          <Card className="content-card">
            <CardHeader title="Comments" subtitle="Keep client feedback attached to the post instead of scattered across chats." />
            <div className="content-card__body stack-list">
              {visibleComments.map((item) => (
                <div className="comment" key={item.id}>
                  <div className="comment__head">
                    <strong>{item.author?.fullName ?? 'Team member'}</strong>
                    {item.isInternal ? <Badge tone="warning">Internal</Badge> : null}
                  </div>
                  <p className="pre-wrap">{item.body}</p>
                  <time>{formatDateTime(item.createdAt)}</time>
                </div>
              ))}
              {comments.error ? <ErrorState message={`Comments could not be loaded. ${comments.error}`} onRetry={comments.refetch} /> : null}
              {!comments.error && !comments.loading && visibleComments.length === 0 ? <p className="muted">No comments yet.</p> : null}
              {comments.loading ? <p className="muted">Loading comments…</p> : null}
              {/* The API takes comments from every role but Sales Agent and Software Developer, who read them only. */}
              {can('posts:comment') ? (
                <>
                  <form className="inline-form" onSubmit={addComment}>
                    <Input
                      aria-label="Comment"
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      placeholder="Add comment…"
                    />
                    <Button type="submit" loading={postComment.loading} disabled={!comment.trim()}>Send</Button>
                  </form>
                  {postComment.error ? <p className="error-box" role="alert">Not sent: {postComment.error}</p> : null}
                  {!isClient ? (
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={commentIsInternal}
                        onChange={(event) => setCommentIsInternal(event.target.checked)}
                      />
                      <span>Internal note (hidden from client)</span>
                    </label>
                  ) : null}
                </>
              ) : (
                <p className="muted">Your role can read the comments on a post but not add to them.</p>
              )}
            </div>
          </Card>
        </section>

        <aside className="detail-side">
          <Card className="content-card action-panel">
            <CardHeader title="Approval actions" subtitle={isClient ? next.clientNote : next.agencyNote} />
            <div className="content-card__body form-grid">
              {!showSubmit && !showReview && !showPublish && !showPlan ? <p className="muted">Nothing for you to do on this post right now.</p> : null}
              {showSubmit ? (
              <>
                <Button onClick={() => transition('submit')} loading={submitReview.loading} disabled={stagesOpen}>Submit to client</Button>
                {stagesOpen && stages ? (
                  <div className="blocker-note" role="status">
                    <strong>Finish {stages.open.length === 1 ? 'this stage' : `these ${stages.open.length} stages`} first</strong>
                    <ul>
                      {stages.open.map((stage) => (
                        <li key={stage.taskId}>
                          <Link className="table-link" to={appRoutes.task(stage.taskId)}>
                            {stage.sequence}. {stage.title}
                          </Link>{' '}
                          <span className="muted">— {humanize(stage.status).toLowerCase()}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
              ) : null}
              {showReview ? (
              <>
                <Button variant="primary" onClick={() => transition('approve')} loading={approve.loading}>Approve</Button>
                <Field label="Note" htmlFor="change-note" hint="Used when requesting changes or rejecting.">
                  <Textarea id="change-note" rows={3} value={changeNote} onChange={(event) => setChangeNote(event.target.value)} />
                </Field>
                <Button variant="secondary" onClick={() => transition('changes')} loading={requestChanges.loading}>Request changes</Button>
                <Button variant="danger-quiet" onClick={() => transition('reject')} loading={reject.loading}>Reject post</Button>
              </>
              ) : null}
              {showPublish ? (
              <>
                <Field label="Published URL" htmlFor="published-url"><Input id="published-url" value={publishedUrl} onChange={(event) => setPublishedUrl(event.target.value)} /></Field>
                <Button onClick={() => transition('publish')} loading={publish.loading}>Mark published</Button>
              </>
              ) : null}
              {showPlan ? (
              <>
                <Field
                  label="Planned publish date"
                  htmlFor="schedule-at"
                  hint="Planning only — the post still moves to Published through the approval actions above."
                >
                  <Input id="schedule-at" type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} />
                </Field>
                <Button variant="secondary" onClick={schedulePost} loading={schedule.loading} disabled={!scheduleAt}>Save publish date</Button>
              </>
              ) : null}
              {(!blockedByStages && submitReview.error) || approve.error || requestChanges.error || reject.error || publish.error ? (
                <p className="error-box" role="alert">
                  {(!blockedByStages && submitReview.error) || approve.error || requestChanges.error || reject.error || publish.error}
                </p>
              ) : null}
            </div>
          </Card>

          {/* Staff only: the client sees the result, not the production line. */}
          {!isClient ? <PostWorkPanel companyId={companyId} post={post.data} /> : null}

          {/* Typed deliverables: Account Manager, Designer and Social Media Manager. */}
          <RoleGate permission="postAssets:manage">
            <PostAssetsPanel companyId={companyId} postId={postId} />
          </RoleGate>

          <AttachmentsPanel
            companyId={companyId}
            parent={{ entityType: 'POST', entityId: postId }}
            title="Attachments"
            subtitle={isClient ? 'Files shared with you on this post.' : 'Reference files on this post. The client can open these.'}
          />

          {canSeeHistory ? (
          <Card className="content-card">
            <CardHeader title="Approval log" />
            <div className="content-card__body">
              {logs.error ? <ErrorState message={logs.error} onRetry={logs.refetch} /> : (
              <Timeline
                empty={logs.loading ? 'Loading…' : undefined}
                items={(logs.data ?? []).map((log) => ({
                  id: log.id,
                  title: log.fromStatus && log.toStatus
                    ? `${humanize(log.action)}: ${humanize(log.fromStatus)} → ${humanize(log.toStatus)}`
                    : humanize(log.action),
                  body: log.note ?? undefined,
                  createdAt: log.createdAt,
                }))}
              />
              )}
            </div>
          </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}