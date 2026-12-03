import { useCallback, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { z } from 'zod';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Fields';
import { Modal } from '@/components/ui/Modal';
import { ApproverPicker } from '@/components/domain/ApproverPicker';
import { TaskPeopleField, type TaskStepFieldErrors } from '@/components/domain/TaskPeople';
import { AttachmentsPanel } from '@/components/domain/AttachmentsPanel';
import { PendingAttachmentsField } from '@/components/domain/PendingAttachmentsField';
import { NO_PENDING_ATTACHMENTS, pendingPayload, type PendingAttachments } from '@/utils/pendingAttachments';
import { TaskTypePicker } from '@/components/domain/TaskTypes';
import { useAsync, useMutation } from '@/hooks/useAsync';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';
import { applyServerFieldErrors } from '@/lib/forms';
import { errorCode, errorMessage } from '@/lib/http';
import { MY_WORK_KEY, queryKeys } from '@/lib/queryClient';
import { responsibilitiesService } from '@/services/responsibilities';
import { tasksService } from '@/services/tasks';
import {
  MAX_TASK_ASSIGNEES,
  TaskPriority,
  TaskReviewErrorCode,
  TaskType,
  TaskAssigneeRole,
  type Membership,
  type Task,
  TaskStepStatus,
} from '@/types/domain';
import { fromInputDateTime, humanize, toInputDateTime } from '@/utils/format';
import { memberLabel, routingForArea, type AreaRouting } from '@/utils/responsibilityRouting';
import { duplicatePeople, formStepsFor, isStepFlow, peopleCount, sameSteps, stepInputs, type FormStep } from '@/utils/taskSteps';

const taskSchema = z.object({
  title: z.string().trim().min(3, 'Task title is required.').max(180, 'Up to 180 characters.'),
  description: z.string().optional(),
  // Any number, none included: a draft may have no type yet.
  taskTypes: z.array(z.nativeEnum(TaskType)),
  customTaskType: z.string().optional(),
  priority: z.nativeEnum(TaskPriority),
  /**
   * The flow's steps, in order; the people inside a step work side by side.
   * Sent as `assignees`. Empty: one assignee and one approver.
   */
  steps: z.array(z.object({
    key: z.string(),
    approverId: z.string(),
    status: z.nativeEnum(TaskStepStatus).optional(),
    people: z.array(z.object({
      key: z.string(),
      userId: z.string(),
      role: z.union([z.nativeEnum(TaskAssigneeRole), z.literal('')]),
      locked: z.boolean().optional(),
      status: z.nativeEnum(TaskStepStatus).optional(),
    })),
  })).refine((steps) => peopleCount(steps as FormStep[]) <= MAX_TASK_ASSIGNEES, `Up to ${MAX_TASK_ASSIGNEES} people per task.`),
  /** The single assignee of a task without steps. */
  assignedToId: z.string().optional(),
  approverId: z.string().optional(),
  dueDate: z.string().optional(),
  // Stage order on a post. Blank means "not a stage".
  sequence: z
    .string()
    .optional()
    .refine((value) => !value || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 50), 'A whole number from 1 to 50.'),
}).superRefine((values, context) => {
  // Mirrors the API's 422 CUSTOM_TASK_TYPE_REQUIRED, so the field is flagged before a round trip.
  if (values.taskTypes.includes(TaskType.OTHER) && !values.customTaskType?.trim()) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['customTaskType'], message: 'Say what the other type of work is.' });
  }
  values.steps.forEach((step, stepIndex) => {
    step.people.forEach((person, personIndex) => {
      const path = ['steps', stepIndex, 'people', personIndex];
      if (!person.userId) context.addIssue({ code: z.ZodIssueCode.custom, path: [...path, 'userId'], message: 'Choose a person, or remove the row.' });
      if (!person.role) context.addIssue({ code: z.ZodIssueCode.custom, path: [...path, 'role'], message: 'Choose the role they play on this task.' });
    });
    if (step.approverId && step.people.some((person) => person.userId === step.approverId)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', stepIndex, 'approverId'], message: 'Choose somebody who is not working on this step.' });
    }
  });
  // Mirrors the API's 400 DUPLICATE_ASSIGNEE: twice on one step, or the same person in the same role anywhere.
  duplicatePeople(values.steps as FormStep[]).forEach(({ step, person, reason }) => {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['steps', step, 'people', person, reason === 'SAME_STEP' ? 'userId' : 'role'],
      message: reason === 'SAME_STEP' ? 'This person is already on this step.' : 'This person is already on the task in this role.',
    });
  });
});

type TaskForm = z.infer<typeof taskSchema>;

/** What a task is about, when it is created from a post, lead or campaign. */
export interface TaskLink {
  relatedEntityType: 'POST' | 'LEAD' | 'CAMPAIGN';
  relatedEntityId: string;
  /** Pre-fills the title, e.g. the post's name. */
  label?: string;
  /** Pre-selects the types, e.g. DESIGN for the design stage of a post. */
  taskTypes?: TaskType[];
  /** The text for `OTHER`, when pre-selected. */
  customTaskType?: string;
  /** Pre-fills the stage number. Posts only. */
  sequence?: number;
}

/** What the form holds for an existing task: every saved field, nothing defaulted over it. */
function formValuesFor(task: Task): TaskForm {
  return {
    title: task.title,
    description: task.description ?? '',
    taskTypes: task.taskTypes ?? [],
    customTaskType: task.customTaskType ?? '',
    priority: task.priority,
    steps: formStepsFor(task),
    // On a flow these describe the live step and are not editable here.
    assignedToId: isStepFlow(task) ? '' : task.assignedToId ?? '',
    approverId: isStepFlow(task) ? '' : task.approverId ?? '',
    dueDate: toInputDateTime(task.dueDate),
    sequence: task.sequence ? String(task.sequence) : '',
  };
}

/**
 * The one task form: creating a task or a draft, editing a draft, editing a
 * task. Passing `task` switches it to editing that task, with the same layout
 * and every saved value restored; a save PATCHes that task instead of
 * creating another. A draft additionally offers Publish, which saves the
 * edits and then issues it.
 *
 * Mount it per task (`key={task.id}`) so each open starts from that task's
 * saved values.
 */
export function TaskModal({
  open,
  companyId,
  onClose,
  members,
  link,
  task,
  onCreated,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  onClose: () => void;
  members: Membership[];
  /** Attach the new task to a record — the post detail's "Add task". */
  link?: TaskLink;
  /** Edit this task (or draft) instead of creating one. */
  task?: Task;
  onCreated?: (task: Task) => void;
  /** After an edit is persisted (and, for Publish, issued). */
  onSaved?: (task: Task) => void;
}) {
  const editing = Boolean(task);
  const isDraft = Boolean(task?.isDraft);
  const form = useForm<TaskForm>({
    resolver: zodResolver(taskSchema),
    defaultValues: task ? formValuesFor(task) : {
      title: link?.label ? `${link.label} — ` : '',
      description: '',
      taskTypes: link?.taskTypes ?? [],
      customTaskType: link?.customTaskType ?? '',
      priority: TaskPriority.MEDIUM,
      steps: [],
      assignedToId: '',
      approverId: '',
      dueDate: '',
      sequence: link?.sequence ? String(link.sequence) : '',
    },
    /*
      Errors from the first Create / Save press onward, then live as fields
      change. Not on blur (UX-06): this form has controls inside its body —
      type chips, "Add steps", attachment buttons — and an error appearing
      under Title when focus left it pushed them down between mouse-down and
      mouse-up, so the click was lost.
    */
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  // A saved task carries its own parent; a new one takes it from the link.
  const onPost = (task?.relatedEntityType ?? link?.relatedEntityType)?.toUpperCase() === 'POST';
  const [pendingFiles, setPendingFiles] = useState<PendingAttachments>(NO_PENDING_ATTACHMENTS);
  const [uploading, setUploading] = useState(false);

  // Stable, so the picker's pre-fill effect does not re-run on every render.
  const setApprover = useCallback(
    (userId: string) => form.setValue('approverId', userId, { shouldDirty: true }),
    [form],
  );
  const watchedTypes = form.watch('taskTypes');
  const watchedCustomType = form.watch('customTaskType') ?? '';

  /*
    The responsibility matrix decides who this work belongs to.

    Until now the matrix was a page nobody opened: it recorded that Dina works
    on Instagram content and Amir approves it, but every task was still routed
    by whoever happened to be filling in this form. Picking an area here reads
    the matrix and fills in the assignee, and names who approves and who is
    told when it slips.

    It fills the field rather than locking it — the person creating the task
    can still override, which is what "expected" means as opposed to
    "permitted". Persisting the area on the task itself (so routing survives
    creation and can drive reassignment) needs a `responsibilityAreaId` field
    on the task API.
  */
  const [areaId, setAreaId] = useState('');
  const matrix = useAsync(
    () => responsibilitiesService.matrix(companyId),
    [companyId],
    { queryKey: queryKeys.responsibilityMatrix(companyId), enabled: open },
  );
  const routing = useMemo(() => routingForArea(matrix.data, areaId), [areaId, matrix.data]);

  const watchedSteps = form.watch('steps') as FormStep[];
  const setSteps = (next: FormStep[]) =>
    form.setValue('steps', next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  // With steps, people and approvers are per step; without, one assignee and one approver.
  const hasSteps = watchedSteps.length > 0;

  const chooseArea = (nextAreaId: string) => {
    setAreaId(nextAreaId);
    const suggested = routingForArea(matrix.data, nextAreaId).executor;
    // Only prefill someone the person picker actually offers: an active member of this client.
    const member = suggested ? members.find((item) => item.userId === suggested.userId && item.status === 'ACTIVE') : undefined;
    // A flow names its own people; the area only fills the single assignee, and never over a choice already made.
    if (!member || form.getValues('steps').length || form.getValues('assignedToId')) return;
    form.setValue('assignedToId', member.userId, { shouldDirty: true });
  };

  const onMutationError = (error: unknown) => {
      const code = errorCode(error);
      if (code === TaskReviewErrorCode.SEQUENCE_TAKEN || code === TaskReviewErrorCode.SEQUENCE_NEEDS_POST) {
        form.setError('sequence', { message: errorMessage(error) });
        return;
      }
      if (code === TaskReviewErrorCode.CUSTOM_TASK_TYPE_REQUIRED) {
        form.setError('customTaskType', { message: 'Say what the other type of work is.' });
        return;
      }
      if (code === TaskReviewErrorCode.ASSIGNEE_NOT_A_MEMBER || code === TaskReviewErrorCode.DUPLICATE_ASSIGNEE) {
        // Point at the row the API named — as the step's person or its approver; fall back to the list as a whole.
        const { userId, role } = error as { userId?: string; role?: string };
        const steps = form.getValues('steps');
        const message = code === TaskReviewErrorCode.ASSIGNEE_NOT_A_MEMBER
          ? 'Not an active member of this client any more. Choose somebody else.'
          : 'This person is already on the task here.';
        const stepIndex = steps.findIndex((step) => step.people.some((person) => person.userId === userId && (!role || person.role === role)));
        const personIndex = stepIndex === -1 ? -1 : steps[stepIndex].people.findIndex((person) => person.userId === userId && (!role || person.role === role));
        const asApprover = code === TaskReviewErrorCode.ASSIGNEE_NOT_A_MEMBER ? steps.findIndex((step) => step.approverId === userId) : -1;
        if (personIndex !== -1) {
          form.setError(`steps.${stepIndex}.people.${personIndex}.${code === TaskReviewErrorCode.ASSIGNEE_NOT_A_MEMBER ? 'userId' : 'role'}`, { message });
        } else if (asApprover !== -1) {
          form.setError(`steps.${asApprover}.approverId`, { message });
        } else {
          form.setError('steps', { message });
        }
        return;
      }
      if (code === TaskReviewErrorCode.STEP_APPROVER_CONFLICT || code === TaskReviewErrorCode.STEP_ORDER_REQUIRED) {
        // The form sends one approver per step and stepOrder on everybody, so this means the saved flow changed underneath.
        form.setError('steps', { message: errorMessage(error) });
        return;
      }
      if (code === TaskReviewErrorCode.STEP_FLOW_STARTED) {
        // Somebody started a step while this form was open. The locked rows here are stale.
        form.setError('steps', { message: 'Somebody started work since you opened this. Close and reopen the task to edit what is left.' });
        return;
      }
      applyServerFieldErrors(form, error);
  };
  // MY_WORK_KEY: a task created, edited or published here may be somebody's work across clients (UX-02).
  const invalidateKeys = [['companies', companyId, 'tasks'], ['companies', companyId, 'posts'], MY_WORK_KEY];
  const create = useMutation(tasksService.create, { invalidateKeys, onError: onMutationError });
  const update = useMutation(tasksService.update, { invalidateKeys, onError: onMutationError });
  const publish = useMutation(tasksService.publishDraft, { invalidateKeys });
  const busy = create.loading || update.loading || publish.loading;
  const mutationError = create.error ?? update.error ?? publish.error;

  // Reset the mutations too, or a previous error is still on screen next open.
  const close = () => {
    form.reset();
    create.reset();
    update.reset();
    publish.reset();
    setAreaId('');
    setPendingFiles(NO_PENDING_ATTACHMENTS);
    onClose();
  };
  const discard = useDiscardGuard(form, open);
  const cancel = discard(close);

  /*
    Editing: PATCH this task with what the form holds. A cleared assignee,
    approver, due date or stage goes as null, which is how the API clears
    them. Types are left out when none are ticked: an empty list is refused,
    and the API cannot clear them once set.
  */
  const saveExisting = async (existing: Task, values: TaskForm): Promise<Task | null> => {
    if (!values.taskTypes.length && (existing.taskTypes ?? []).length) {
      form.setError('taskTypes', { message: 'Keep at least one type.' });
      return null;
    }
    const steps = stepInputs(values.steps as FormStep[]);
    const stepsChanged = !sameSteps(steps, existing);
    const assigneeChanged = (values.assignedToId || '') !== (existing.assignedToId ?? '');
    return update.mutate(companyId, existing.id, {
      title: values.title.trim(),
      description: values.description ?? '',
      taskTypes: values.taskTypes,
      customTaskType: values.customTaskType,
      priority: values.priority,
      // The WHOLE flow, in order, and only when it changed: left out, the API keeps it as it is.
      ...(stepsChanged ? { assignees: steps } : {}),
      /*
        A flow takes its people and approvers per step: `assignedToId` on a
        flow is a 400, and `approverId` would re-route the live step (that is
        the review card's "Change approver", not this form).
      */
      ...(steps.length ? {} : {
        ...(assigneeChanged || stepsChanged ? { assignedToId: values.assignedToId || null } : {}),
        approverId: values.approverId || null,
      }),
      dueDate: fromInputDateTime(values.dueDate ?? '') ?? null,
      ...(onPost ? { sequence: values.sequence ? Number(values.sequence) : null } : {}),
    });
  };

  const save = (asDraft: boolean) => form.handleSubmit(async (values) => {
    if (task) {
      const saved = await saveExisting(task, values);
      if (!saved) return;
      // Save draft keeps it a draft; the primary button on a draft publishes it.
      if (isDraft && !asDraft) {
        const published = await publish.mutate(companyId, task.id);
        if (!published) {
          // The edits are saved; only the publish failed. Keep the dialog open with the error.
          onSaved?.(saved);
          form.reset(formValuesFor(saved));
          return;
        }
        toast.success('Published. Everybody on it has been told.');
        onSaved?.(published);
      } else {
        toast.success(isDraft ? 'Draft saved.' : 'Task updated.');
        onSaved?.(saved);
      }
      close();
      return;
    }
    const result = await create.mutate(companyId, {
      title: values.title.trim(),
      description: values.description,
      taskTypes: values.taskTypes,
      customTaskType: values.customTaskType,
      isDraft: asDraft,
      priority: values.priority,
      assignees: stepInputs(values.steps as FormStep[]),
      // Without steps: one assignee, and an approver — empty means "let the matrix decide".
      assignedToId: values.assignedToId || undefined,
      approverId: values.approverId || undefined,
      dueDate: fromInputDateTime(values.dueDate ?? ''),
      relatedEntityType: link?.relatedEntityType,
      relatedEntityId: link?.relatedEntityId,
      sequence: onPost && values.sequence ? Number(values.sequence) : undefined,
      ...pendingPayload(pendingFiles),
    });
    if (result) {
      toast.success(asDraft ? 'Draft saved. Find it under My drafts.' : 'Task created.');
      onCreated?.(result);
      close();
    }
  });
  const submit = save(false);
  const saveDraft = save(true);

  const title = !editing ? 'Create task' : isDraft ? 'Edit draft' : 'Edit task';
  const primaryLabel = !editing ? 'Create task' : isDraft ? 'Publish task' : 'Save changes';
  // The draft button is for work not issued yet: a new task, or a draft.
  const offerDraft = !editing || isDraft;

  return (
    <Modal
      open={open}
      onClose={cancel}
      title={title}
      footer={(
        <>
          <Button variant="secondary" type="button" onClick={cancel} disabled={busy}>Cancel</Button>
          {offerDraft ? <Button variant="secondary" type="button" onClick={saveDraft} disabled={uploading || busy}>Save draft</Button> : null}
          <Button type="submit" form="task-form" loading={form.formState.isSubmitting || busy} disabled={uploading}>{primaryLabel}</Button>
        </>
      )}
    >
      {isDraft ? <p className="muted task-form__note">A draft only you can see. Save it as often as you like; Publish issues it and tells everybody on it.</p> : null}
      <form id="task-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Title" htmlFor="task-title" required error={form.formState.errors.title?.message}>
          <Input id="task-title" maxLength={180} {...form.register('title')} />
        </Field>
        <Field label="Description" htmlFor="task-description" optional error={form.formState.errors.description?.message}>
          <Textarea id="task-description" rows={4} maxLength={3000} {...form.register('description')} />
        </Field>
        <TaskTypePicker
          value={watchedTypes}
          customValue={watchedCustomType}
          onChange={(next) => form.setValue('taskTypes', next, { shouldDirty: true })}
          onCustomChange={(next) => form.setValue('customTaskType', next, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
          error={form.formState.errors.taskTypes?.message}
          customError={form.formState.errors.customTaskType?.message}
          disabled={busy}
        />
        <Field label="Priority" htmlFor="task-priority" required error={form.formState.errors.priority?.message}>
          <Select id="task-priority" {...form.register('priority')}>{Object.values(TaskPriority).map((item) => <option key={item} value={item}>{humanize(item)}</option>)}</Select>
        </Field>
        <Field
          label="Responsibility area"
          htmlFor="task-area" optional
          hint="Picking an area routes the task using the responsibility matrix."
        >
          <Select id="task-area" value={areaId} onChange={(event) => chooseArea(event.target.value)} disabled={matrix.loading}>
            <option value="">{matrix.loading ? 'Loading areas…' : 'No area — assign manually'}</option>
            {(matrix.data?.areas ?? []).map((area) => (
              <option key={area.id} value={area.id}>{area.name}</option>
            ))}
          </Select>
        </Field>

        {areaId ? (
          <RoutingSummary
            routing={routing}
            executorIsMember={Boolean(routing.executor && members.some((member) => member.userId === routing.executor?.userId))}
          />
        ) : null}

        <TaskPeopleField
          value={watchedSteps}
          onChange={setSteps}
          members={members}
          errors={stepErrors(form.formState.errors.steps)}
          error={form.formState.errors.steps?.message ?? form.formState.errors.steps?.root?.message}
          disabled={busy}
        />

        {hasSteps ? (
          <Field label="Due date" htmlFor="due" optional error={form.formState.errors.dueDate?.message}>
            <Input id="due" type="datetime-local" {...form.register('dueDate')} />
          </Field>
        ) : (
          <>
            <div className="grid-2">
              <AssigneeField
                members={members}
                value={form.watch('assignedToId') ?? ''}
                savedName={task?.assignedTo?.fullName || task?.assignedTo?.email}
                onChange={(next) => form.setValue('assignedToId', next, { shouldDirty: true })}
              />
              <Field label="Due date" htmlFor="due" optional error={form.formState.errors.dueDate?.message}>
                <Input id="due" type="datetime-local" {...form.register('dueDate')} />
              </Field>
            </div>
            {/*
              Pre-filled from `resolve-approver` for the chosen types, and
              refilled when they change. Whoever is picked here is who the task
              waits on at "Submit for review". A flow has per-step approvers
              instead, so this field is only for a task without steps.
            */}
            {open ? (
              <ApproverPicker
                companyId={companyId}
                taskTypes={watchedTypes}
                members={members}
                value={form.watch('approverId') ?? ''}
                onChange={setApprover}
                error={form.formState.errors.approverId?.message}
                // Suggest an approver only for new work: editing must never replace the saved one on open.
                autoResolve={!editing}
              />
            ) : null}
          </>
        )}
        {onPost ? (
          <Field
            label="Stage on this post"
            htmlFor="task-sequence" optional
            hint="Stages run lowest number first; each waits for the ones before it. Leave blank if order doesn't matter."
            error={form.formState.errors.sequence?.message}
          >
            <Input id="task-sequence" type="number" inputMode="numeric" min={1} max={50} step={1} {...form.register('sequence')} />
          </Field>
        ) : null}
        {task ? (
          // A saved task's attachments are live records: list, add and remove them directly.
          <AttachmentsPanel companyId={companyId} parent={{ entityType: 'TASK', entityId: task.id }} title="Attachments" />
        ) : (
          <PendingAttachmentsField
            companyId={companyId}
            value={pendingFiles}
            onChange={setPendingFiles}
            onBusyChange={setUploading}
            disabled={busy}
          />
        )}
        {mutationError ? <p className="error-box" role="alert">{mutationError}</p> : null}
      </form>
    </Modal>
  );
}

/** react-hook-form's per-step errors, flattened to what the steps field shows. */
function stepErrors(errors: unknown): Array<TaskStepFieldErrors | undefined> | undefined {
  if (!Array.isArray(errors)) return undefined;
  const message = (value: unknown) => (value as { message?: string } | undefined)?.message;
  return errors.map((entry) => {
    if (!entry) return undefined;
    const step = entry as { approverId?: unknown; people?: unknown };
    return {
      approverId: message(step.approverId),
      people: Array.isArray(step.people)
        ? step.people.map((person) => (person ? { userId: message((person as { userId?: unknown }).userId), role: message((person as { role?: unknown }).role) } : undefined))
        : undefined,
    };
  });
}

/**
 * The one person working on a task without steps. A saved assignee who is no
 * longer an active member stays selectable, so editing does not silently drop
 * them.
 */
function AssigneeField({
  members,
  value,
  savedName,
  onChange,
}: {
  members: Membership[];
  value: string;
  savedName?: string;
  onChange: (userId: string) => void;
}) {
  const active = members
    .filter((member) => member.status === 'ACTIVE')
    .map((member) => ({ userId: member.userId, name: member.user?.fullName ?? member.user?.email ?? member.userId }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const missing = Boolean(value) && !active.some((member) => member.userId === value);

  return (
    <Field label="Assignee" htmlFor="task-assignee" optional hint="Who does the work. Add steps above when it passes between people.">
      <Select id="task-assignee" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Unassigned</option>
        {missing ? <option value={value}>{savedName ?? value}</option> : null}
        {active.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
      </Select>
    </Field>
  );
}

/** What the matrix says about this area, in the words the matrix uses. */
function RoutingSummary({ routing, executorIsMember }: { routing: AreaRouting; executorIsMember: boolean }) {
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Works on it', value: memberLabel(routing.executor) },
    { label: 'Approves', value: memberLabel(routing.approver) },
    { label: 'Supervises', value: memberLabel(routing.supervisor) },
  ];
  if (routing.informed.length) {
    rows.push({ label: 'Informed', value: routing.informed.map(memberLabel).join(', ') });
  }

  return (
    <div className="routing-summary">
      <p className="eyebrow">From the responsibility matrix</p>
      {rows.map((row) => (
        <div className="routing-summary__row" key={row.label}>
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
      {!routing.executor ? (
        <p className="muted">Nobody is set to work on this area yet — assign someone manually, or fill the matrix in.</p>
      ) : null}
      {routing.executor && !executorIsMember ? (
        <p className="muted">
          {memberLabel(routing.executor)} is named in the matrix but is not an active member of this client, so the
          assignee was left empty.
        </p>
      ) : null}
    </div>
  );
}