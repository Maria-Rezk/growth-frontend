import { leadAssigneeFilter } from '@/config/pendingPolicies';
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
import { Pagination } from '@/components/ui/Pagination';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState, ErrorState } from '@/components/ui/State';
import { KanbanBoard } from '@/components/domain/KanbanBoard';
import { RoleGate } from '@/components/domain/RoleGate';
import { StatusBadge } from '@/components/domain/StatusBadges';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useUrlFilters } from '@/hooks/useDashboardFilters';
import { applyServerFieldErrors } from '@/lib/forms';
import { leadsService } from '@/services/leads';
import { queryKeys } from '@/lib/queryClient';
import { useAssignableMembers } from '@/hooks/useAssignableMembers';
import { fromInputDateTime, formatDateTime, humanize } from '@/utils/format';
import { LEAD_PIPELINE } from '@/utils/workflow';
import { LeadStatus, LeadSource, type Lead, type Membership } from '@/types/domain';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';
import { BoardSkeleton } from '@/components/ui/Skeleton';
import { useTaskActor } from '@/hooks/useTaskActor';
import { Badge } from '@/components/ui/Badge';
import { AssigneeOptions } from '@/components/domain/AssigneeOptions';
import { assigneeUserId, assigneeValueFor } from '@/utils/assigneeOptions';
import { contactLinks, followUpBucket, isAdrift, isOpenLead, looksLikeDuplicate, type FollowUpBucket } from '@/utils/leadFollowUp';
import { formatWaiting } from '@/utils/taskReview';
import { AppliedFilters, IgnoredLinkFilter, KpiOriginNotice, type AppliedFilter } from '@/components/domain/KpiOrigin';
import { formatYmdRange, isYmd } from '@/utils/agencyTime';
import { isUuid } from '@/utils/dashboardFilters';
import { matchesLeadFollowUp } from '@/utils/kpiDrillDown';

const STATUS_OPTIONS = Object.values(LeadStatus);
const SOURCE_OPTIONS = Object.values(LeadSource);
type ViewMode = 'pipeline' | 'table';
type AssigneeNameFn = (id?: string | null) => string;

// Table view paginates in small pages; the pipeline board needs a broader
// slice so the kanban columns stay representative.
const TABLE_PAGE_SIZE = 25;
const PIPELINE_PAGE_SIZE = 100;

const leadSchema = z.object({
  name: z.string().trim().min(2, 'Lead name is required.'),
  email: z.union([z.string().trim().email('Enter a valid email address.'), z.literal('')]).optional(),
  phone: z.string().optional(),
  source: z.nativeEnum(LeadSource),
  interestedService: z.string().optional(),
  notes: z.string().optional(),
  nextFollowUpAt: z.string().optional(),
  assignedToId: z.string().optional(),
});

type LeadForm = z.infer<typeof leadSchema>;

export function LeadsPage() {
  return (
    <RequireCompany>
      {(companyId) => (
        <RoleGate
          permission="leads:manage"
          fallback={<EmptyState title="Leads are not part of your role" description="The Account Manager and the Sales Agents work the lead pipeline for this client." />}
        >
          <LeadsInner companyId={companyId} />
        </RoleGate>
      )}
    </RequireCompany>
  );
}

const LEAD_FILTER_DEFAULTS = { status: '', source: '', search: '', view: 'pipeline', page: '1', scope: 'all', due: '', dueFrom: '', dueTo: '', assignee: '' } as const;
type Scope = 'all' | 'mine';
/** `period` is the dashboard's "Follow-ups today": due between `dueFrom` and `dueTo`, agency timezone. */
type DueFilter = '' | 'overdue' | 'today' | 'week' | 'none' | 'period';

function LeadsInner({ companyId }: { companyId: string }) {
  // Filters and the page live in the URL so a filtered pipeline is a link,
  // and Back from a lead lands on the same page of the same list.
  const [urlFilters, setUrlFilters] = useUrlFilters<Record<keyof typeof LEAD_FILTER_DEFAULTS, string>>(LEAD_FILTER_DEFAULTS);
  const { status, source, search } = urlFilters;
  const scope = (urlFilters.scope === 'mine' ? 'mine' : 'all') as Scope;
  const { dueFrom, dueTo, assignee } = urlFilters;
  const periodValid = isYmd(dueFrom) && isYmd(dueTo) && dueFrom <= dueTo;
  const due = (['overdue', 'today', 'week', 'none'].includes(urlFilters.due) || (urlFilters.due === 'period' && periodValid) ? urlFilters.due : '') as DueFilter;
  const { userId } = useTaskActor();
  const view = (urlFilters.view === 'table' ? 'table' : 'pipeline') as ViewMode;
  const page = Math.max(1, Number.parseInt(urlFilters.page, 10) || 1);
  const setPage = (value: number) => setUrlFilters({ page: String(value) });
  const setScope = (value: Scope) => setUrlFilters({ scope: value, page: '1' });
  const setDue = (value: DueFilter) => setUrlFilters({ due: value, dueFrom: '', dueTo: '', page: '1' });
  const debouncedSearch = useDebouncedValue(search);
  const [createOpen, setCreateOpen] = useState(false);

  const pageSize = view === 'pipeline' ? PIPELINE_PAGE_SIZE : TABLE_PAGE_SIZE;
  // A named owner (from a dashboard link) wins over "My leads". Only a UUID reaches the API: anything else is a 400.
  const assignedToId = assignee && isUuid(assignee) ? assignee : scope === 'mine' && userId ? userId : undefined;
  const listFilters = {
    status: status || undefined,
    source: source || undefined,
    search: debouncedSearch || undefined,
    assignedToId,
  };
  const filters = { ...listFilters, limit: pageSize, offset: (page - 1) * pageSize };

  const leads = useAsync(
    () => leadsService.listPaged(companyId, filters),
    [companyId, status, source, debouncedSearch, page, view, assignedToId],
    { queryKey: queryKeys.leads(companyId, filters), enabled: !due },
  );

  /*
    A follow-up filter needs every matching lead, not one server page: the
    API cannot filter by follow-up date, and filtering a fetched page of 25
    showed only that page's matches. Page 1 could read "no leads" while page
    3 held the overdue ones, and the pager counted leads the filter had
    removed. With a follow-up filter on, the list is read in full (with the
    field filters) and paged here.
  */
  const dueLeads = useAsync(
    () => leadsService.list(companyId, listFilters),
    [companyId, status, source, debouncedSearch, assignedToId],
    { queryKey: [...queryKeys.leads(companyId, listFilters), 'due-filter'], enabled: Boolean(due) },
  );

  /*
    Counts come from their own request, deliberately WITHOUT the status
    filter. Deriving them from `leads.data.items` meant clicking a tile
    filtered the list and then zeroed every other tile — the control
    destroyed its own readout. Search and source still apply, so the tiles
    answer "how many leads match my search, per stage".
  */
  const countFilters = { source: source || undefined, search: debouncedSearch || undefined };
  const counts = useAsync(
    () => leadsService.statusCounts(companyId, LEAD_PIPELINE, countFilters),
    [companyId, source, debouncedSearch],
    { queryKey: queryKeys.leadCounts(companyId, countFilters) },
  );

  const members = useAssignableMembers(companyId);

  /*
    The follow-up tiles are the agent's day: overdue, today, this week, and
    the leads nobody has scheduled. They read an unfiltered list (scope only,
    like the task alerts) so a status filter cannot make "overdue" read 0.
  */
  const allLeads = useAsync(
    () => leadsService.list(companyId, scope === 'mine' && userId ? { assignedToId: userId } : undefined),
    [companyId, scope, userId],
    { queryKey: [...queryKeys.leads(companyId, { scope, userId }), 'follow-up'] },
  );
  const followUp = useMemo(() => {
    const open = (allLeads.data ?? []).filter(isOpenLead);
    const count = (bucket: FollowUpBucket) => open.filter((lead) => followUpBucket(lead) === bucket).length;
    return { overdue: count('overdue'), today: count('today'), week: count('week'), none: open.filter(isAdrift).length };
  }, [allLeads.data]);

  /*
    Any filter or view change restarts from page 1 so offsets stay valid, in
    one URL update with the change itself. These used to be two updates (the
    filter, then the page), and the second erased the first, so none of them
    applied (N-6).
  */
  const setStatusFilter = (value: string) => setUrlFilters({ status: value, page: '1' });
  const setSourceFilter = (value: string) => setUrlFilters({ source: value, page: '1' });
  const setSearchFilter = (value: string) => setUrlFilters({ search: value, page: '1' });
  const setViewMode = (value: ViewMode) => setUrlFilters({ view: value, page: '1' });
  const filtersActive = Boolean(status || source || search || due || assignee);
  const clearFilters = () => setUrlFilters({ status: '', source: '', search: '', due: '', dueFrom: '', dueTo: '', assignee: '', page: '1' });

  const assigneeName = useMemo<AssigneeNameFn>(() => {
    const map = new Map<string, string>();
    (members.data ?? []).forEach((m) => map.set(m.userId, m.user?.fullName ?? m.user?.email ?? m.userId));
    // While members are still loading, say so rather than claiming "Assigned"
    // for a name we simply haven't fetched yet.
    return (id) => {
      if (!id) return 'Unassigned';
      return map.get(id) ?? (members.loading ? '…' : 'Unknown member');
    };
  }, [members.data, members.loading]);

  const list = due ? dueLeads : leads;
  const dueRows = (dueLeads.data ?? []).filter((lead) => {
    if (assignee && lead.assignedToId !== assignee) return false;
    if (due === 'none') return isAdrift(lead);
    if (due === 'period' || due === 'overdue') return matchesLeadFollowUp(lead, { due, dueFrom, dueTo });
    return followUpBucket(lead) === due;
  });
  const rows = due ? dueRows.slice((page - 1) * pageSize, page * pageSize) : leads.data?.items ?? [];
  const total = due ? dueRows.length : leads.data?.total ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const appliedFilters: AppliedFilter[] = [];
  if (due === 'period') appliedFilters.push({ key: 'due', label: `Open, follow-up due ${formatYmdRange(dueFrom, dueTo)}`, onRemove: () => setDue('') });
  if (assignee) appliedFilters.push({ key: 'assignee', label: `Assigned to ${assigneeName(assignee)}`, onRemove: () => setUrlFilters({ assignee: '', page: '1' }) });

  const columns = useMemo<Column<Lead>[]>(() => [
    { key: 'name', header: 'Lead', sortValue: (lead) => lead.name, render: (lead) => <div><Link className="table-link" to={`/leads/${lead.id}`}>{lead.name}</Link><p className="muted">{lead.email ?? lead.phone ?? 'No contact'}</p></div> },
    { key: 'source', header: 'Source', sortValue: (lead) => lead.source ?? '', render: (lead) => lead.source ? humanize(lead.source) : '—' },
    { key: 'status', header: 'Status', sortValue: (lead) => lead.status, render: (lead) => <StatusBadge value={lead.status} /> },
    { key: 'assigned', header: 'Assigned', sortValue: (lead) => assigneeName(lead.assignedToId), render: (lead) => assigneeName(lead.assignedToId) },
    { key: 'followUp', header: 'Next follow-up', sortValue: (lead) => lead.nextFollowUpAt ?? '', render: (lead) => <FollowUpCell lead={lead} /> },
    { key: 'created', header: 'Created', sortValue: (lead) => lead.createdAt ?? '', render: (lead) => formatDateTime(lead.createdAt) },
    { key: 'actions', header: '', className: 'cell-right', render: (lead) => <ButtonLink to={`/leads/${lead.id}`} variant="secondary" size="sm">Open</ButtonLink> },
  ], [assigneeName]);

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle="Social enquiries and website forms, assigned and tracked through to close."
        action={
          <span className="button-row leads-header-actions">
            <RoleGate permission="leads:manage" fallback={<Button size="sm" disabled>New lead</Button>}>
              <Button size="sm" onClick={() => setCreateOpen(true)}>New lead</Button>
            </RoleGate>
            {/* Phones only (CSS): the view switch rides in this row, which has
                room to spare, instead of taking a row of its own in the
                filter card. The card's own switch serves wider screens. Both
                read and set the same URL value. */}
            <span className="leads-view leads-view--phone">
              <SegmentedControl<ViewMode>
                label="Lead view"
                value={view}
                onChange={setViewMode}
                options={[{ label: 'Pipeline', value: 'pipeline' }, { label: 'Table', value: 'table' }]}
              />
            </span>
          </span>
        }
      />

      <KpiOriginNotice />

      <div className="task-alerts task-alerts--4 kpi-strip">
        <DueTile label="Overdue" value={followUp.overdue} tone="danger" active={due === 'overdue'} onClick={() => setDue(due === 'overdue' ? '' : 'overdue')} helper="Follow-up date has passed." loading={allLeads.loading} />
        <DueTile label="Due today" value={followUp.today} tone="warning" active={due === 'today'} onClick={() => setDue(due === 'today' ? '' : 'today')} helper="Contact them before the day ends." loading={allLeads.loading} />
        <DueTile label="This week" value={followUp.week} tone="info" active={due === 'week'} onClick={() => setDue(due === 'week' ? '' : 'week')} helper="Within the next seven days." loading={allLeads.loading} />
        <DueTile label="No follow-up set" value={followUp.none} tone="neutral" active={due === 'none'} onClick={() => setDue(due === 'none' ? '' : 'none')} helper="Open leads nobody has scheduled." loading={allLeads.loading} />
      </div>

      <div className="pipeline-summary card" role="group" aria-label="Filter by pipeline stage">
        {LEAD_PIPELINE.map((item) => (
          <button
            key={item}
            type="button"
            className="pipeline-summary__item"
            onClick={() => setStatusFilter(status === item ? '' : item)}
            aria-pressed={status === item}
          >
            <span>{humanize(item)}</span>
            {/* "—" on failure too: a failed count must not read as "nobody in this stage". */}
            <strong title={counts.error ? `Could not load: ${counts.error}` : undefined}>{counts.loading || counts.error ? '—' : counts.data?.[item] ?? 0}</strong>
            {/* Phones (CSS): on the chip that filters, a sign that pressing again
                clears it. Decorative: the button already says "pressed". */}
            {status === item ? <span className="pipeline-summary__clear" aria-hidden="true">×</span> : null}
          </button>
        ))}
      </div>

      <div className="toolbar toolbar--leads card">
        <div className="toolbar__filters toolbar__filters--wide">
          <div className="field">
            <span className="field__label">Scope</span>
            <SegmentedControl<Scope>
              label="Lead scope"
              value={scope}
              onChange={setScope}
              options={[{ label: 'All leads', value: 'all' }, { label: 'My leads', value: 'mine' }]}
            />
          </div>
          <Field label="Search" htmlFor="lead-search">
            <Input id="lead-search" placeholder="Search name or contact" value={search} onChange={(event) => setSearchFilter(event.target.value)} />
          </Field>
          {/* Hidden on phones (CSS), where the stage chips above are the status
              filter: the same seven statuses, the same URL value, and pressing
              the active chip again is "All statuses". */}
          <Field label="Status" htmlFor="lead-filter" className="toolbar__status">
            <Select id="lead-filter" value={status} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}
            </Select>
          </Field>
          <Field label="Source" htmlFor="lead-source-filter">
            <Select id="lead-source-filter" value={source} onChange={(event) => setSourceFilter(event.target.value)}>
              <option value="">All sources</option>
              {SOURCE_OPTIONS.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}
            </Select>
          </Field>
          {/* The last column of the single filter row on wide screens; on
              phones the header carries the switch instead. */}
          <div className="field toolbar__view leads-view leads-view--wide">
            <span className="field__label">View</span>
            <SegmentedControl<ViewMode>
              label="Lead view"
              value={view}
              onChange={setViewMode}
              options={[{ label: 'Pipeline', value: 'pipeline' }, { label: 'Table', value: 'table' }]}
            />
          </div>
        </div>
      </div>

      {urlFilters.due && !due ? (
        <IgnoredLinkFilter
          message="The follow-up filter in this link is not valid (it needs a known value and, for a period, a start on or before its end), so it is not applied."
          onClear={() => setUrlFilters({ due: '', dueFrom: '', dueTo: '', page: '1' })}
        />
      ) : null}
      <AppliedFilters items={appliedFilters} />

      {view === 'pipeline' ? (
        <PipelineView
          loading={list.loading}
          refreshing={list.refreshing}
          error={list.error}
          rows={rows}
          onRetry={list.refetch}
          assigneeName={assigneeName}
          filtersActive={filtersActive}
          onClearFilters={clearFilters}
          onCreate={() => setCreateOpen(true)}
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(lead) => lead.id}
            loading={list.loading}
            error={list.error}
            onRetry={list.refetch}
            emptyTitle={filtersActive ? 'No leads match these filters' : 'No leads yet'}
            emptyDescription={filtersActive ? undefined : 'Every enquiry from social, the website or a referral becomes a lead here, with a follow-up date so nothing goes cold.'}
            emptyAction={filtersActive
              ? <Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>
              : <RoleGate permission="leads:manage"><Button size="sm" onClick={() => setCreateOpen(true)}>Add the first lead</Button></RoleGate>}
            defaultSortKey="name"
          />
          {totalPages > 1 ? <Pagination page={page} totalPages={totalPages} onPageChange={setPage} /> : null}
          {total > 0 ? <p className="muted">Showing {rows.length} of {total} leads.</p> : null}
        </>
      )}

      <LeadModal open={createOpen} companyId={companyId} onClose={() => setCreateOpen(false)} members={members.data ?? []} existing={allLeads.data ?? []} />
    </>
  );
}

/**
 * The board previously rendered with `items={[]}` while loading, so all seven
 * columns read "No leads here" before popping to real data, and an error
 * appeared *below* a board that was still showing empty columns.
 */
function PipelineView({
  loading,
  refreshing,
  error,
  rows,
  onRetry,
  assigneeName,
  page,
  totalPages,
  onPageChange,
  filtersActive,
  onClearFilters,
  onCreate,
}: {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  rows: Lead[];
  onRetry: () => void;
  assigneeName: AssigneeNameFn;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  filtersActive: boolean;
  onClearFilters: () => void;
  onCreate: () => void;
}) {
  if (loading) return <BoardSkeleton columns={LEAD_PIPELINE} />;
  if (error) return <Card><ErrorState message={error} onRetry={onRetry} /></Card>;

  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState
          title={filtersActive ? 'No leads match these filters' : 'No leads yet'}
          description={filtersActive ? 'Clear the search or choose a different stage.' : 'Every enquiry from social, the website or a referral becomes a lead here, with a follow-up date so nothing goes cold.'}
          action={filtersActive
            ? <Button variant="secondary" size="sm" onClick={onClearFilters}>Clear filters</Button>
            : <RoleGate permission="leads:manage"><Button size="sm" onClick={onCreate}>Add the first lead</Button></RoleGate>}
        />
      </Card>
    );
  }

  return (
    <section className="board-section" aria-label="Sales pipeline board">
      {refreshing ? <p className="muted" aria-live="polite">Updating…</p> : null}
      <KanbanBoard
        columns={LEAD_PIPELINE}
        items={rows}
        renderCard={(lead) => <LeadBoardCard lead={lead} assigneeName={assigneeName(lead.assignedToId)} />}
        emptyText="No leads here."
      />
      {totalPages > 1 ? <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} /> : null}
    </section>
  );
}

function LeadBoardCard({ lead, assigneeName }: { lead: Lead; assigneeName: string }) {
  return (
    // A box, not a link: the contact links inside cannot live in an <a>. The
    // name link stretches over the card (kanban-card__link) so it still opens on click.
    <div className="kanban-card kanban-card--stretched">
      <div className="kanban-card__head">
        <Link to={`/leads/${lead.id}`} className="kanban-card__link"><strong>{lead.name}</strong></Link>
        <StatusBadge value={lead.status} />
      </div>
      <p>{lead.email ?? lead.phone ?? lead.interestedService ?? 'No contact details yet.'}</p>
      <div className="kanban-card__meta">
        <span>{lead.source ? humanize(lead.source) : 'No source'}</span>
        <span>{assigneeName}</span>
      </div>
      <ContactRow lead={lead} />
      <div className="kanban-card__footer">
        <FollowUpCell lead={lead} compact />
      </div>
    </div>
  );
}

function LeadModal({ open, companyId, onClose, members, existing }: { open: boolean; companyId: string; onClose: () => void; members: Membership[]; existing: Lead[] }) {
  const { userId } = useTaskActor();
  const form = useForm<LeadForm>({
    resolver: zodResolver(leadSchema),
    // A lead is born owned: whoever adds it follows it up, unless they say otherwise.
    defaultValues: { name: '', email: '', phone: '', source: LeadSource.INSTAGRAM, interestedService: '', notes: '', nextFollowUpAt: '', assignedToId: userId ?? '' },
    mode: 'onBlur',
  });

  // "Looks like Nour Clinic (Contacted, 3 days ago)" — before the second record exists.
  const watchedEmail = form.watch('email');
  const watchedPhone = form.watch('phone');
  const duplicate = useMemo(
    () => existing.find((lead) => looksLikeDuplicate({ email: watchedEmail, phone: watchedPhone }, lead)) ?? null,
    [existing, watchedEmail, watchedPhone],
  );

  const create = useMutation(leadsService.create, {
    // Prefix key: refreshes every filtered list AND the pipeline counts.
    invalidateKeys: [['companies', companyId, 'leads']],
    onError: (error) => applyServerFieldErrors(form, error),
  });

  // Clear both the form and the mutation, otherwise a previous error is still
  // on screen the next time the modal opens.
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
      name: values.name.trim(),
      email: values.email || undefined,
      phone: values.phone,
      source: values.source,
      interestedService: values.interestedService,
      notes: values.notes,
      nextFollowUpAt: fromInputDateTime(values.nextFollowUpAt ?? ''),
      assignedToId: values.assignedToId || undefined,
      // no status — backend sets NEW
    });
    if (result) {
      toast.success('Lead created.');
      close();
    }
  });

  return (
    <Modal
      open={open}
      onClose={cancel}
      title="Create lead"
      footer={
        <>
          <Button variant="secondary" type="button" onClick={cancel}>Cancel</Button>
          <Button type="submit" form="lead-form" loading={form.formState.isSubmitting || create.loading} disabled={uploading}>Create lead</Button>
        </>
      }
    >
      <form id="lead-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Name" htmlFor="lead-name" required error={form.formState.errors.name?.message}>
          <Input id="lead-name" aria-invalid={Boolean(form.formState.errors.name)} {...form.register('name')} />
        </Field>
        <div className="grid-2">
          <Field label="Email" htmlFor="lead-email" optional error={form.formState.errors.email?.message}>
            <Input id="lead-email" type="email" aria-invalid={Boolean(form.formState.errors.email)} {...form.register('email')} />
          </Field>
          <Field label="Phone" htmlFor="lead-phone" optional error={form.formState.errors.phone?.message}>
            <Input id="lead-phone" {...form.register('phone')} />
          </Field>
        </div>
        <div className="grid-2">
          <Field label="Source" htmlFor="lead-source" required error={form.formState.errors.source?.message}>
            <Select id="lead-source" {...form.register('source')}>
              {SOURCE_OPTIONS.map((item) => <option key={item} value={item}>{humanize(item)}</option>)}
            </Select>
          </Field>
          <Field label="Next follow-up" htmlFor="lead-followup" optional>
            <Input id="lead-followup" type="datetime-local" {...form.register('nextFollowUpAt')} />
          </Field>
        </div>
        {duplicate ? (
          <div className="review-note review-note--inline" role="status">
            <div>
              <p className="review-note__title">Looks like an existing lead</p>
              <p>
                <Link className="table-link" to={`/leads/${duplicate.id}`}>{duplicate.name}</Link> has the same {duplicate.email && duplicate.email.toLowerCase() === (watchedEmail ?? '').trim().toLowerCase() ? 'email' : 'phone'} —
                {' '}{humanize(duplicate.status)}, updated {formatDateTime(duplicate.updatedAt ?? duplicate.createdAt)}. Open it instead of creating a second one.
              </p>
            </div>
          </div>
        ) : null}
        <Field label="Interested service" htmlFor="lead-service" optional hint="What the lead asked about.">
          <Input id="lead-service" {...form.register('interestedService')} />
        </Field>
        <Field label="Assigned to" htmlFor="lead-assignee" optional hint="Who follows this lead up. Defaults to you.">
          <Select
            id="lead-assignee"
            value={assigneeValueFor(members, form.watch('assignedToId'))}
            onChange={(event) => form.setValue('assignedToId', assigneeUserId(event.target.value), { shouldDirty: true })}
          >
            <AssigneeOptions members={members} canHold={leadAssigneeFilter()} currentUserId={form.watch('assignedToId')} />
          </Select>
        </Field>
        <Field label="Notes" htmlFor="lead-notes" optional>
          <Textarea id="lead-notes" rows={3} {...form.register('notes')} />
        </Field>
        <PendingAttachmentsField companyId={companyId} value={pendingFiles} onChange={setPendingFiles} onBusyChange={setUploading} disabled={create.loading} />
        {create.error ? <p className="error-box" role="alert">{create.error}</p> : null}
      </form>
    </Modal>
  );
}


/** One of the four follow-up tiles. Pressed = the list is filtered to it. */
function DueTile({ label, value, helper, tone, active, onClick, loading }: { label: string; value: number; helper: string; tone: 'danger' | 'warning' | 'info' | 'neutral'; active: boolean; onClick: () => void; loading: boolean }) {
  return (
    // A zero is not a warning: the tone colours only a count that needs attention.
    <button type="button" className={`task-alert card due-tile due-tile--${tone}${active ? ' due-tile--active' : ''}${!loading && value === 0 ? ' due-tile--zero' : ''}`} onClick={onClick} aria-pressed={active}>
      <span>{label}</span>
      <strong>{loading ? '—' : value}</strong>
      <p>{helper}</p>
    </button>
  );
}

/** The follow-up date with its urgency: red when past, amber today, plain otherwise, and "not set" when adrift. */
function FollowUpCell({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  const bucket = followUpBucket(lead);
  if (!isOpenLead(lead)) return <span className="muted">{compact ? 'Closed' : '—'}</span>;
  if (!lead.nextFollowUpAt) return <Badge tone="warning">No follow-up set</Badge>;
  if (bucket === 'overdue') {
    return (
      <span className="cell-stack">
        <span className="danger-text">{formatDateTime(lead.nextFollowUpAt)}</span>
        <span className="danger-text">overdue by {formatWaiting(lead.nextFollowUpAt)}</span>
      </span>
    );
  }
  return (
    <span className="cell-stack">
      <span>{formatDateTime(lead.nextFollowUpAt)}</span>
      {bucket === 'today' ? <Badge tone="warning">Today</Badge> : null}
    </span>
  );
}

/** Tap-to-contact on the card. Sits above the card's stretched link, so a tap here never opens the card. */
function ContactRow({ lead }: { lead: Lead }) {
  const links = contactLinks(lead);
  if (!links.email && !links.phone && !links.whatsapp) return null;
  return (
    <div className="contact-row">
      {links.whatsapp ? <a href={links.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a> : null}
      {links.phone ? <a href={links.phone}>Call</a> : null}
      {links.email ? <a href={links.email}>Email</a> : null}
    </div>
  );
}
