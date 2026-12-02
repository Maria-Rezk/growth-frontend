import { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { RequireCompany } from '@/components/layout/RequireCompany';
import { PageHeader, Card } from '@/components/ui/Card';
import { Button, ButtonLink } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Field, Input, Select, Textarea } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { PendingAttachmentsField } from '@/components/domain/PendingAttachmentsField';
import { NO_PENDING_ATTACHMENTS, pendingPayload, type PendingAttachments } from '@/utils/pendingAttachments';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState, ErrorState } from '@/components/ui/State';
import { KanbanBoard } from '@/components/domain/KanbanBoard';
import { PublishingDue } from '@/components/domain/PublishingDue';
import { ContentCalendar } from '@/components/domain/ContentCalendar';
import { RoleGate } from '@/components/domain/RoleGate';
import { StatusBadge } from '@/components/domain/StatusBadges';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useUrlFilters } from '@/hooks/useDashboardFilters';
import { AppliedFilters, KpiOriginNotice, type AppliedFilter } from '@/components/domain/KpiOrigin';
import { useAuth } from '@/context/AuthContext';
import { usersService } from '@/services/users';
import { matchesPostAuthor } from '@/utils/kpiDrillDown';
import { isPlatformAdmin } from '@/types/domain';
import { applyServerFieldErrors } from '@/lib/forms';
import { contentService } from '@/services/content';
import { queryKeys } from '@/lib/queryClient';
import { fromInputDateTime, formatDateTime, humanize } from '@/utils/format';
import { postBoardFor, visibleToViewer } from '@/utils/workflow';
import { useClientView } from '@/hooks/useClientView';
import { PostStatus, type ContentPost } from '@/types/domain';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';
import { BoardSkeleton } from '@/components/ui/Skeleton';

const STATUS_OPTIONS = Object.values(PostStatus);
type ViewMode = 'board' | 'table' | 'calendar';

// Backend enums — values must match exactly; labels are display-only.
const PLATFORM_OPTIONS = [
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'FACEBOOK', label: 'Facebook' },
  { value: 'TIKTOK', label: 'TikTok' },
  { value: 'LINKEDIN', label: 'LinkedIn' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'WEBSITE', label: 'Website' },
] as const;

const CONTENT_TYPE_OPTIONS = [
  { value: 'POST', label: 'Post' },
  { value: 'REEL', label: 'Reel' },
  { value: 'STORY', label: 'Story' },
  { value: 'CAROUSEL', label: 'Carousel' },
  { value: 'VIDEO', label: 'Video' },
] as const;

const postSchema = z.object({
  title: z.string().trim().min(3, 'Post title is required.'),
  contentPlanId: z.string().optional(),
  platform: z.enum(['INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'LINKEDIN', 'WHATSAPP', 'WEBSITE']),
  contentType: z.enum(['POST', 'REEL', 'STORY', 'CAROUSEL', 'VIDEO']),
  caption: z.string().optional(),
  visualBrief: z.string().optional(),
  scheduledAt: z.string().optional(),
});

type PostForm = z.infer<typeof postSchema>;

export function PostsPage() {
  return <RequireCompany>{(companyId) => <PostsInner companyId={companyId} />}</RequireCompany>;
}

const POST_FILTER_DEFAULTS = { status: '', search: '', view: 'board', createdBy: '' } as const;

function PostsInner({ companyId }: { companyId: string }) {
  // Filters live in the URL so a filtered board is a link, and a reload keeps it.
  const [urlFilters, setUrlFilters] = useUrlFilters<Record<keyof typeof POST_FILTER_DEFAULTS, string>>(POST_FILTER_DEFAULTS);
  const { status, search, createdBy } = urlFilters;
  const view = (urlFilters.view === 'table' || urlFilters.view === 'calendar' ? urlFilters.view : 'board') as ViewMode;
  const setStatus = (value: string) => setUrlFilters({ status: value });
  const setSearch = (value: string) => setUrlFilters({ search: value });
  const setView = (value: ViewMode) => setUrlFilters({ view: value });
  const filtersActive = Boolean(status || search || createdBy);
  const clearFilters = () => setUrlFilters({ status: '', search: '', createdBy: '' });
  const debouncedSearch = useDebouncedValue(search);
  const [createOpen, setCreateOpen] = useState(false);

  const filters = { status: status || undefined, search: debouncedSearch || undefined };
  const posts = useAsync(
    () => contentService.listPosts(companyId, filters),
    [companyId, status, debouncedSearch],
    { queryKey: queryKeys.posts(companyId, filters) },
  );
  /*
    The summary tiles count from the *unfiltered* list below, not from
    `posts.data`: counting the filtered list meant clicking a tile filtered the
    board and then zeroed every other tile. The reports overview used to supply
    them, but it is Account Manager / Client Owner only, so every other role
    saw zeros.
  */
  // Unfiltered, so the publishing strip sees every scheduled post whatever
  // the board is filtered to. Same key the client Home reads — one request.
  const allPosts = useAsync(() => contentService.listPosts(companyId), [companyId], { queryKey: queryKeys.posts(companyId) });

  // A client-only person is shown only what the API would show them, whatever a response contains.
  const { isClient } = useClientView();
  const visibleAll = visibleToViewer(allPosts.data ?? [], isClient);

  // Counted from the posts themselves: the overview is Account Manager / Client Owner only, and a role without it saw every tile read 0.
  const postsByStatus = allPosts.data ? visibleAll.reduce<Record<string, number>>((counts, post) => ({ ...counts, [post.status]: (counts[post.status] ?? 0) + 1 }), {}) : undefined;

  // `createdBy` comes from the operations dashboard: its employee filter counts "Waiting on clients" by post author.
  const rows = visibleToViewer(posts.data ?? [], isClient).filter((post) => matchesPostAuthor(post, createdBy));

  // The author's name, from the staff list the dashboard already loaded. Admin-only, and only fetched when needed.
  const { user } = useAuth();
  const staff = useAsync(() => usersService.list(), [], {
    queryKey: queryKeys.employees,
    enabled: Boolean(createdBy) && isPlatformAdmin(user?.platformRole),
  });
  const authorName = staff.data?.find((person) => person.id === createdBy);
  const appliedFilters: AppliedFilter[] = createdBy
    ? [{ key: 'createdBy', label: `Created by ${authorName?.fullName ?? authorName?.email ?? 'the selected employee'}`, onRemove: () => setUrlFilters({ createdBy: '' }) }]
    : [];

  const columns = useMemo<Column<ContentPost>[]>(() => [
    { key: 'title', header: 'Post', sortValue: (post) => post.title, render: (post) => <div><Link className="table-link" to={`/posts/${post.id}`}>{post.title}</Link><p className="muted">{post.platform ?? 'No platform'} · {post.contentType ?? 'Content'}</p></div> },
    { key: 'status', header: 'Status', sortValue: (post) => post.status, render: (post) => <StatusBadge value={post.status} /> },
    { key: 'date', header: 'Scheduled', sortValue: (post) => post.scheduledAt ?? '', render: (post) => formatDateTime(post.scheduledAt) },
    { key: 'created', header: 'Created', sortValue: (post) => post.createdAt ?? '', render: (post) => formatDateTime(post.createdAt) },
    { key: 'actions', header: '', className: 'cell-right', render: (post) => <ButtonLink to={`/posts/${post.id}`} variant="secondary" size="sm">Open</ButtonLink> },
  ], []);

  return (
    <>
      <PageHeader
        title="Content posts"
        subtitle="Draft, client approval, scheduling and publishing."
        action={
          <RoleGate permission="posts:create" fallback={<Button size="sm" disabled>New post</Button>}>
            <Button size="sm" onClick={() => setCreateOpen(true)}>New post</Button>
          </RoleGate>
        }
      />

      <KpiOriginNotice />

      <PublishingDue companyId={companyId} posts={visibleAll} onPublished={() => { void allPosts.refetch(); void posts.refetch(); }} />

      <div className="workflow-summary card" role="group" aria-label="Filter by workflow stage">
        {postBoardFor(visibleAll, isClient).map((item) => (
          <button
            key={item}
            type="button"
            className="workflow-summary__item"
            onClick={() => setStatus(status === item ? '' : item)}
            aria-pressed={status === item}
          >
            <span>{humanize(item)}</span>
            <strong>{postsByStatus ? postsByStatus[item] ?? 0 : '—'}</strong>
          </button>
        ))}
      </div>

      <div className="toolbar card">
        <div className="toolbar__filters">
          <Field label="Search" htmlFor="post-search">
            <Input id="post-search" placeholder="Search title or caption" value={search} onChange={(event) => setSearch(event.target.value)} />
          </Field>
          <Field label="Status" htmlFor="status-filter">
            <Select id="status-filter" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}
            </Select>
          </Field>
        </div>
        <SegmentedControl<ViewMode>
          label="Content view"
          value={view}
          onChange={setView}
          options={[{ label: 'Board', value: 'board' }, { label: 'Table', value: 'table' }, { label: 'Calendar', value: 'calendar' }]}
        />
      </div>

      {view === 'calendar' ? null : <AppliedFilters items={appliedFilters} />}

      {view === 'calendar' ? (
        // The calendar reads every post, not the filtered page: a month with
        // a status filter applied would look emptier than it is.
        <ContentCalendar posts={visibleAll} />
      ) : view === 'board' ? (
        <PostBoardView
          loading={posts.loading}
          refreshing={posts.refreshing}
          error={posts.error}
          rows={rows}
          onRetry={posts.refetch}
          filtersActive={filtersActive}
          onClearFilters={clearFilters}
          onCreate={() => setCreateOpen(true)}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(post) => post.id}
          loading={posts.loading}
          error={posts.error}
          onRetry={posts.refetch}
          emptyTitle={filtersActive ? 'No posts match these filters' : 'No content yet'}
          emptyDescription={filtersActive ? undefined : 'Start with a draft, or generate a month of ideas in the AI studio and apply them here.'}
          emptyAction={filtersActive
            ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>
            : <RoleGate permission="posts:create"><span className="button-row"><Button size="sm" onClick={() => setCreateOpen(true)}>Create the first draft</Button><ButtonLink to="/ai-studio" variant="secondary" size="sm">Open AI studio</ButtonLink></span></RoleGate>}
          defaultSortKey="title"
        />
      )}

      <PostFormModal open={createOpen} companyId={companyId} onClose={() => setCreateOpen(false)} />
    </>
  );
}

/** Empty columns during load, and an error under a stale board, both fixed. */
function PostBoardView({
  loading,
  refreshing,
  error,
  rows,
  onRetry,
  filtersActive,
  onClearFilters,
  onCreate,
}: {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  rows: ContentPost[];
  onRetry: () => void;
  filtersActive: boolean;
  onClearFilters: () => void;
  onCreate: () => void;
}) {
  const { isClient } = useClientView();
  if (loading) return <BoardSkeleton columns={postBoardFor(rows, isClient)} />;
  if (error) return <Card><ErrorState message={error} onRetry={onRetry} /></Card>;

  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState
          title={filtersActive ? 'No posts match these filters' : 'No content yet'}
          description={filtersActive ? 'Clear the search or pick another status.' : 'Start with a draft, or generate a month of ideas in the AI studio and apply them here.'}
          action={filtersActive
            ? <Button variant="secondary" size="sm" onClick={onClearFilters}>Clear filters</Button>
            : <RoleGate permission="posts:create"><span className="button-row"><Button size="sm" onClick={onCreate}>Create the first draft</Button><ButtonLink to="/ai-studio" variant="secondary" size="sm">Open AI studio</ButtonLink></span></RoleGate>}
        />
      </Card>
    );
  }

  return (
    <section className="board-section" aria-label="Approval and publishing board">
      {refreshing ? <p className="muted" aria-live="polite">Updating…</p> : null}
      <KanbanBoard
        columns={postBoardFor(rows, isClient)}
        items={rows}
        renderCard={(post) => <PostBoardCard post={post} />}
        emptyText="No content here."
      />
    </section>
  );
}

function PostBoardCard({ post }: { post: ContentPost }) {
  return (
    <Link to={`/posts/${post.id}`} className="kanban-card">
      <div className="kanban-card__head">
        <strong>{post.title}</strong>
        <StatusBadge value={post.status} />
      </div>
      <p>{post.caption || post.visualBrief || 'No caption or visual brief added yet.'}</p>
      <div className="kanban-card__meta">
        <span>{post.platform ?? 'Platform missing'}</span>
        <span>{post.contentType ?? 'Content'}</span>
      </div>
      <div className="kanban-card__footer">
        <span>Scheduled</span>
        <strong>{formatDateTime(post.scheduledAt)}</strong>
      </div>
    </Link>
  );
}

export function PostFormModal({ open, companyId, onClose, planId, onCreated }: { open: boolean; companyId: string; onClose: () => void; /** Pre-select a content plan — the plan page's "Add post". */ planId?: string; onCreated?: (post: ContentPost) => void }) {
  // Content plans for the optional plan selector.
  const plans = useAsync(
    () => contentService.listPlans(companyId),
    [companyId],
    { queryKey: queryKeys.contentPlans(companyId) },
  );
  const form = useForm<PostForm>({
    resolver: zodResolver(postSchema),
    defaultValues: { title: '', contentPlanId: planId ?? '', caption: '', visualBrief: '', platform: 'INSTAGRAM', contentType: 'POST', scheduledAt: '' },
    mode: 'onBlur',
  });

  const create = useMutation(contentService.createPost, {
    // Prefix match: refreshes every filtered posts list + dependent views.
    invalidateKeys: [['companies', companyId, 'posts'], queryKeys.reportOverview(companyId)],
    onError: (error) => applyServerFieldErrors(form, error),
  });

  const [pendingFiles, setPendingFiles] = useState<PendingAttachments>(NO_PENDING_ATTACHMENTS);
  const [uploading, setUploading] = useState(false);

  const close = () => {
    form.reset();
    create.reset();
    setPendingFiles(NO_PENDING_ATTACHMENTS);
    onClose();
  };
  const discard = useDiscardGuard(form, open);
  const cancel = discard(close);

  const submit = form.handleSubmit(async (values) => {
    const result = await create.mutate(companyId, {
      ...pendingPayload(pendingFiles),
      title: values.title.trim(),
      contentPlanId: values.contentPlanId || undefined,
      caption: values.caption,
      visualBrief: values.visualBrief,
      platform: values.platform,
      contentType: values.contentType,
      scheduledAt: fromInputDateTime(values.scheduledAt ?? ''),
      // no status — the backend assigns the initial status and rejects it if sent
    });
    if (result) {
      toast.success('Draft post created.');
      onCreated?.(result);
      close();
    }
  });

  return (
    <Modal open={open} onClose={cancel} title="Create content draft" footer={<><Button variant="secondary" type="button" onClick={cancel}>Cancel</Button><Button type="submit" form="post-form" loading={form.formState.isSubmitting || create.loading} disabled={uploading}>Create draft</Button></>}>
      <form id="post-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Title" htmlFor="post-title" required error={form.formState.errors.title?.message}>
          <Input id="post-title" {...form.register('title')} />
        </Field>
        <Field label="Content plan" htmlFor="content-plan" optional hint="Attach this post to a monthly plan.">
          <Select id="content-plan" {...form.register('contentPlanId')}>
            <option value="">No plan</option>
            {(plans.data ?? []).map((plan) => <option key={plan.id} value={plan.id}>{plan.title}</option>)}
          </Select>
        </Field>
        <div className="grid-2">
          <Field label="Platform" htmlFor="platform" required error={form.formState.errors.platform?.message}>
            <Select id="platform" {...form.register('platform')}>
              {PLATFORM_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </Select>
          </Field>
          <Field label="Content type" htmlFor="content-type" required error={form.formState.errors.contentType?.message}>
            <Select id="content-type" {...form.register('contentType')}>
              {CONTENT_TYPE_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Caption" htmlFor="caption" optional hint="Keep this editable. AI output should still pass through human review." error={form.formState.errors.caption?.message}>
          <Textarea id="caption" rows={5} {...form.register('caption')} />
        </Field>
        <Field label="Visual brief" htmlFor="visualBrief" optional error={form.formState.errors.visualBrief?.message}>
          <Textarea id="visualBrief" rows={4} {...form.register('visualBrief')} />
        </Field>
        <Field label="Schedule date" htmlFor="scheduledAt" optional error={form.formState.errors.scheduledAt?.message}>
          <Input id="scheduledAt" type="datetime-local" {...form.register('scheduledAt')} />
        </Field>
        <PendingAttachmentsField companyId={companyId} value={pendingFiles} onChange={setPendingFiles} onBusyChange={setUploading} disabled={create.loading} />
        {create.error ? <p className="error-box" role="alert">{create.error}</p> : null}
      </form>
    </Modal>
  );
}