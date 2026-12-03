# Product Decision Register — non-financial audit

**Date:** 1 December 2026 (register form 2 December 2026) · **For:** Product Owner · **Source:** `docs/product-audit-2026-12-01.md` §F (PO-01…PO-12)
**Backend read:** `manaf88/CRM-PLATFORM` `task-draft` at `71758a5` (read-only). Deployed commit unknown.

**3 December 2026: PO-01, PO-02, PO-03, PO-04, PO-05, PO-06, PO-07 and PO-11 APPROVED** (recommended option A
unless the register says otherwise). PO-08, PO-09, PO-10 and PO-12 remain recommendations.

**Status of every other entry: RECOMMENDATION — NOT APPROVED.** An entry becomes a requirement only when you mark it
*Approved* (with the date and any change to the recommendation) in the register below. The two switches in
`src/config/pendingPolicies.ts` — PO-11 (lead assignees) and the self-removal part of PO-03 — are now **on**,
following the 3 December approvals. Where the frontend only narrows what it offers, the API remains the
enforcement: a hidden control is guidance, not a permission.

Except where the register marks an entry Approved, nothing here is decided. Each "Recommended" is a proposal for your approval; until you approve, the frontend
keeps today's behaviour (or, where noted, a conservative interim) and the backend developer should not build
the dependent ticket. "Approval required: Yes" means the choice sets a business rule (who may do what, what a
client sees, which state moves are allowed) and must come from you.

## Register

Priority order: P0 first, then the P1 items that unblock the most backend work.

| Order | ID | Status | Frontend state today | Decided by / date |
|---|---|---|---|---|
| 1 | PO-01 | **Approved** (amended: Reviewer also gets reports; campaign summaries for both client roles) | Phase 1 workspace separation in the frontend (agency / client portal switching, per-workspace cache, My work on agency clients only). Reviewer reports and campaign summaries **not enabled**: they wait for the backend contract (BE-15/BE-16) | PO, 2026-12-03 |
| 2 | PO-03 | **Approved** (A) | Self-removal block **on**; last Account Manager/Supporter cannot be removed or suspended in the UI; API guard BE-05 pending | PO, 2026-12-03 |
| 3 | PO-09 | Recommendation | Leads hidden from client portal (unchanged) | — |
| 4 | PO-11 | **Approved** (A) | `leadAssigneesMustWorkLeads` **on**; API guard BE-08 pending | PO, 2026-12-03 |
| 5 | PO-02 | **Approved** (A) | Done not offered on tasks with an approver; Cancel only for creator, assigners, admins; API guard BE-04 pending | PO, 2026-12-03 |
| 6 | PO-04 | **Approved** (A) — **partly implemented** | Map-restricted "Move to" actions for plan editors (agency only, existing update endpoint). Client plan approval not built: no endpoint; the agency still records the client's yes (interim). Client-portal plan behaviour unchanged; BE-09/BE-18 pending | PO, 2026-12-03 |
| 7 | PO-12 | Recommendation (pending) | Interim: plan editors (`plans:manage`, the API's existing rule) record the client's yes with "Record client approval". No new permission; the button is new with PO-04 | — |
| 8 | PO-08 | Recommendation | Unchanged (review only on Ready for client) | — |
| 9 | PO-05 | **Approved** (A) | No frontend change possible yet: the API has no marker for automation-created tasks (BE-10) | PO, 2026-12-03 |
| 10 | PO-06 | **Approved** (A) | No frontend change: needs the BE-11 Schedule endpoint (contract not defined) | PO, 2026-12-03 |
| 11 | PO-10 | Recommendation | Unchanged (browser time zone on My work / Leads) | — |
| 12 | PO-07 | **Approved** (A) | Notification links now per reader (report → report or Reports; invitation → Members for AMs); emission BE-13 pending | PO, 2026-12-03 |

## Summary matrix

| ID | Decision | Affected workflow | Recommended | Priority | Approval required | Blocks |
|---|---|---|---|---|---|---|
| PO-01 | What a client account may read | W8, W5, W2, W6 | Client sees posts (non-draft), non-draft plans, brand profile, reports (Owner), campaign name/status/dates only; never tasks, leads, matrix or budgets | **P0** | Yes | BE-03 |
| PO-02 | Closing a reviewed task without review; who may cancel | W4 | Done only via approval when an approver exists; cancel = creator, assigners, admins | **P1** | Yes | BE-04 |
| PO-03 | Removing a person who holds work; last Account Manager | W1, W7 | Block removing the last AM/Supporter and self-removal; show held work (built); reassignment advised, not forced | **P1** | Yes | BE-05 |
| PO-04 | Content plan lifecycle and client visibility | W3 | Forward path Draft → Internal review → Client review → Approved, one step back allowed, Archive from any; clients never see Draft/Internal review | **P1** | Yes | BE-09, plan status control |
| PO-05 | Automation-created tasks | W5, W2 | System actor; assignee/approver from the matrix; skip if an open generated task exists | P2 | Yes | BE-10 |
| PO-06 | "Scheduled" post status | W5 | Add a Schedule action from Approved | P2 | Yes | BE-11 |
| PO-07 | Invitation and report notifications | W1, W9 | Emit them | P3 | Yes | BE-13 |
| PO-08 | Client changing their mind after approving | W5 | Keep the UI narrow (review only on Ready for client) | P2 | Yes | — |
| PO-09 | Leads model; Client Owner working leads | W2 | Leads are each client's prospects, worked by the agency only; no "convert to client" | **P1** | Yes | BE-03, BE-08 |
| PO-10 | Calendar for "due today" | W2, W4, W10 | Agency calendar (Asia/Amman) everywhere | P3 | Yes | — |
| PO-11 | Lead assignee eligibility (LEAD-01, built) | W2 | Keep: Account Manager, Supporter, Sales Agent | **P1** | Yes (confirm) | BE-08 |
| PO-12 | Who may change a plan's status, and how (PLAN-01) | W3 | Plan editors (AM, Supporter, SMM) along the PO-04 transition map | **P1** | Yes | Plan status control |

**Pay-attention items you named, and where they sit:** client data visibility → PO-01 (+ BE-01, which is not a
decision: internal comments must never reach a client); internal vs client-visible post comments → BE-01 /
BE-12 (no decision needed — the product already defines internal comments as hidden from the client);
task approval and cancellation → PO-02; Account Manager removal → PO-03; content plan lifecycle → PO-04 +
PO-12; lead assignment eligibility → PO-09 + PO-11.

---

## PO-01 · What may a client account read?

- **Workflow:** W8 client isolation, W5 post review, W2 leads, W6 campaigns.
- **Current behaviour.** The client portal shows only Home, Posts (not Draft / Internal review), Content plans,
  Brand profile, Reports (Client Owner) and Notifications. The API, however, serves client accounts: every
  task with comments and activity log (`TASK_VIEW_ROLES`), every lead with notes and status history (no role
  guard on lead reads), campaigns including budget (`CAMPAIGN_VIEW_ROLES`), the responsibility matrix, and plans
  in every status. Agency-internal post comments are also returned (BE-01 — a defect, not an option).
- **Business problem.** What the client may see is decided by the UI alone. Anyone with a client login and a
  browser's network panel sees internal review notes, the sales pipeline run for them, budgets and staffing.
- **Options.**
  A. *(Recommended)* Client sees: posts not in Draft/Internal review, their comments that are not internal,
     approval history; plans not in Draft/Internal review; brand profile; reports (Owner: overview, shared
     reports); campaign name, objective, status and dates **without budget**. Client never sees: tasks, task
     comments/activity, leads and notes, responsibility matrix, AI generations.
  B. A plus read-only campaign budget.
  C. Keep today's API breadth and accept the UI as the only boundary.
- **Implications.** A closes the exposure with one shared "client-only caller" check on the backend; C leaves a
  confidentiality risk that grows with every client invited. A may break any external integration reading
  these endpoints with a client token (none known).
- **Frontend impact.** None for A/B (the portal already shows only these); campaign budget is not shown to
  clients today. Defence-in-depth filters stay.
- **Backend impact.** BE-03: 403 for client-only callers on tasks, leads, matrix; strip budget/currency from
  campaign reads (A); plan filtering (with PO-04).
- **Priority:** P0 (confidentiality). **Approval required:** Yes.

## PO-02 · Task approval and cancellation

- **Workflow:** W4 task steps and approvals.
- **Current behaviour.** UI: the status menu on a non-step task offers To do / In progress / Blocked / Done /
  Canceled to every internal role; a step-flow task offers only Cancel, to every internal role. API: same —
  `PATCH /tasks/:id/status` lets any internal member set Done on a task that has an approver (skipping review)
  and Canceled on any task, step flows included.
- **Business problem.** The approval gate can be skipped by the person whose work it checks, and a member with
  no part in a task can stop a whole multi-step flow. Dashboard "completed" counts include unreviewed work.
- **Options.**
  A. *(Recommended)* With an approver, Done only through Approve; without an approver, Done as today. Cancel
     allowed for the task's creator, Account Manager / Supporter / Social Media Manager / Art Director /
     Marketing Manager (the assigners) and platform admins.
  B. A for Done; leave Cancel open to all internal roles.
  C. Keep today's behaviour.
- **Implications.** A makes the activity log and dashboard trustworthy; people who used "Done" as a shortcut
  will need the approver to act (or an assigner to remove the approver).
- **Frontend impact.** After the backend lands: drop Done from the status menu when an approver is set; show
  Cancel only to the allowed roles (small, `TaskDetailPage.tsx`). Not done now — it would set the rule.
- **Backend impact.** BE-04: 409 `REVIEW_ACTIONS_ONLY` for status → Done on a task with an approver; 403 on
  Cancel for others.
- **Priority:** P1. **Approval required:** Yes.

## PO-03 · Removing a person who holds work; the last Account Manager

- **Workflow:** W1 client set-up, W7 removal/deactivation.
- **Current behaviour.** API: an Account Manager may remove (suspend) any member, including themselves and the
  last Account Manager; open task steps, reviews and leads stay assigned to the removed person. UI (MEM-01): the dialog lists the person's open tasks and leads on the client (live); removing
  yourself is named as such and your access is re-read afterwards (live); hiding Remove on your own row is built
  but **switched off** until approval (`blockSelfRemoval`). Admins suspend instead of remove and already see held reviews when deactivating an employee.
- **Business problem.** A client can be left with nobody able to manage it; work silently waits on somebody
  who can no longer act.
- **Options.**
  A. *(Recommended)* Backend blocks removing/suspending the last active Account Manager or Supporter and blocks
     self-removal for non-admins; UI shows held work (built); reassignment is advised, not forced.
  B. A plus mandatory reassignment (cannot remove while holding open work).
  C. Warn only (today's UI), no backend guard.
- **Implications.** B is safest but slows offboarding and needs a bulk-reassign screen (new work). A covers the
  "unmanaged client" risk at low cost.
- **Frontend impact.** A: none beyond what is built (map the new 409 codes to messages). B: a reassignment step
  in the Remove flow (new feature, estimate separately).
- **Backend impact.** BE-05 guards; BE-14 `approverId` filter so held reviews can be counted for AMs too.
- **Priority:** P1. **Approval required:** Yes (including confirming the self-removal block already built).

## PO-04 · Content plan lifecycle and client visibility

- **Workflow:** W3 content planning.
- **Current behaviour.** API: five statuses, any status may be set from any other by AM / Supporter / SMM; no
  client approval endpoint; clients receive plans in every status. UI (this branch): status shown read-only
  as a badge with its meaning, on the list and the plan page; **no control** — the earlier free status menu was
  withdrawn at your instruction ("no unrestricted transitions").
- **Business problem.** A plan's status is the agency's commitment to the client, but nothing records it or
  constrains it, and a client can see unfinished draft plans through the API.
- **Options.**
  A. *(Recommended)* Agency-recorded lifecycle with a fixed map: Draft → Internal review → Client review →
     Approved; each step may also go one step back; Archived from any status; Archived → Draft to reopen.
     Clients never see Draft / Internal review plans.
  B. A plus a client action on plans (Approve / Request changes, logged and notified, mirroring posts).
  C. Free statuses for plan editors (the API today).
- **Implications.** A is small and auditable; B gives the client a real say but is a new workflow (endpoints,
  notifications, client UI). C is what the frontend had built and you rejected.
- **Frontend impact.** A: a "Move to …" control offering only the allowed next statuses (small; the status list
  and meanings already exist in `workflow.ts`). B: client buttons on the plan page.
- **Backend impact.** BE-09: enforce the map (409 on others), filter Draft/Internal review for client-only
  callers; B adds endpoints.
- **Priority:** P1. **Approval required:** Yes.

## PO-05 · Automation-created tasks

- **Workflow:** W5 (post changes requested → fix-up tasks), W2 (lead interested → follow-up task).
- **Current behaviour.** API creates the tasks as the user whose action fired the rule (a Client Owner when the
  client requests changes), assigns the oldest member with a matching role, sets no approver, and creates new
  tasks every time the event repeats. Automations page (AM) manages rules; runs are listed.
- **Business problem.** Internal tasks appear "created by" the client; the wrong person may get the work; the
  doer hits "approver required" on submit; repeated change requests pile up duplicates.
- **Options.** A *(Recommended)* system actor + matrix-resolved assignee and approver + skip if an open generated
  task exists. B keep, add de-duplication only. C keep as is.
- **Frontend impact.** Show "Automation" as creator when `createdById` is null (small).
- **Backend impact.** BE-10.
- **Priority:** P2. **Approval required:** Yes.

## PO-06 · "Scheduled" post status

- **Workflow:** W5. **Current:** nothing sets Scheduled except the edit endpoint the frontend no longer uses
  (BE-02); the UI stores a planned date on approved posts. **Problem:** a board column and tile that only fill
  from old data. **Options:** A *(Recommended)* Schedule action from Approved (with date) → Scheduled; B retire
  the status. **Frontend:** A adds a button on approved posts; B removes the column. **Backend:** BE-11.
  **Priority:** P2. **Approval required:** Yes.

## PO-07 · Invitation and report notifications

- **Workflow:** W1, W9. **Current:** the three types exist and the UI routes them, but the API never sends them.
  **Problem:** the AM is not told when an invitee joins; nobody is told a report is ready. **Options:**
  A *(Recommended)* emit (invitation created/accepted → inviting AM; report created → client's AMs);
  B remove the types. **Frontend:** none for A. **Backend:** BE-13. **Priority:** P3. **Approval required:** Yes.

## PO-08 · May a client change their mind after approving?

- **Workflow:** W5. **Current:** API allows request-changes and reject from Approved, approve from Changes
  requested, re-submit from Approved; UI offers review only while Ready for client. **Problem:** a client who
  approves by mistake must ask the agency to resubmit. **Options:** A *(Recommended)* keep the UI narrow (clear,
  auditable); B expose "Withdraw approval" (request changes from Approved) to the client. **Frontend:** B is a
  small addition to the post review panel. **Backend:** none. **Priority:** P2. **Approval required:** Yes.

## PO-09 · Leads model; does a Client Owner work leads?

- **Workflow:** W2. **Current:** leads are scoped to a client (the client's prospects, worked by the agency);
  there is no conversion of a won lead into anything; the API lets a Client Owner create and update leads, the
  UI hides leads from the client portal. **Problem:** the two layers disagree on whether the client takes part
  in the pipeline. **Options:** A *(Recommended)* agency-only pipeline (UI as today; backend removes
  `CLIENT_OWNER` from lead writes, BE-03/BE-08); B client co-owns the pipeline (new client Leads screens).
  **Frontend:** none for A; B is a new client feature. **Priority:** P1. **Approval required:** Yes.

## PO-10 · Calendar for "due today"

- **Workflow:** W2, W4, W10. **Current:** My work and Leads group by the viewer's browser time zone; the
  operations dashboard and its drill-downs use the agency's (Asia/Amman, `VITE_AGENCY_TIMEZONE`). **Problem:** a
  person travelling, or in another country, sees different "today" counts from the dashboard. **Options:**
  A *(Recommended)* agency calendar everywhere (reuse `agencyTime.ts`); B per-viewer everywhere (dashboard
  changes); C keep. **Frontend:** A is small (`dueBuckets.ts`, `leadFollowUp.ts`). **Backend:** none (D-5 asks
  the API to return its time zone). **Priority:** P3. **Approval required:** Yes.

## PO-11 · Lead assignee eligibility (LEAD-01, built — confirm)

- **Workflow:** W2. **Current (this branch):** built but **switched off** (`leadAssigneesMustWorkLeads`), so the
  pickers still offer every active member. When switched on, the lead "Assigned to" pickers offer members holding Account
  Manager, Supporter or Sales Agent (the roles that can open and update a lead in this frontend); whoever holds
  the lead now stays listed; a member whose roles did not load stays offered. **Before:** every active member,
  including designers, copywriters and client contacts, who then received a notification for a lead they could
  not open. API still accepts any active member (BE-08).
- **Options.** A *(Recommended)* keep; B also allow Client Owner (only if PO-09 = B); C revert to everyone.
- **Implications.** A removes a dead end and matches the existing permission model rather than adding a new
  rule; it is a one-line revert (`canHold={canWorkLeads}`).
- **Priority:** P1. **Approval required:** Yes (confirmation).

## PO-12 · Who may change a plan's status, and how

- **Workflow:** W3. **Current (this branch):** read-only; no control (see PO-04). **Options:** A *(Recommended)*
  plan editors (AM, Supporter, SMM — the API's existing rule) along the PO-04 transition map; B Account Manager
  only; C nobody until a client approval flow exists. **Frontend:** a guarded "Move to …" control after the
  decision. **Backend:** BE-09 for enforcement. **Priority:** P1. **Approval required:** Yes.

---

## Acceptance criteria (apply only once the decision is approved)

Written for the recommended option. If you choose an alternative, these are rewritten before any work starts.

**PO-01 — client read scope.** Given a Client Owner on client X: they can open Home, Posts (not Draft/Internal
review), Content plans (not Draft/Internal review, with PO-04), Brand profile, Reports and Notifications; the API
answers 403 for tasks, task comments/activity, leads, lead notes/history and the responsibility matrix; campaign
reads carry no budget or currency. A person who is Client Owner *and* Designer on X keeps full staff access. The
client portal shows no link to any 403 area.

**PO-02 — task approval and cancellation.** Given a task with an approver: no status control offers Done; the
API refuses Done on the status endpoint (409) and Approve closes it. Given a task without an approver: Done stays
available. Cancel is offered to, and accepted from, only the creator, Account Manager, Supporter, Social Media
Manager, Art Director, Marketing Manager and platform admins; everyone else sees no Cancel and gets 403.

**PO-03 — removal and the last Account Manager.** A non-admin is never offered Remove on their own row and the
API answers 409 if attempted. Removing or suspending the last active Account Manager/Supporter of a client is
refused with a message naming the rule. Before any removal the dialog lists the person's open tasks and leads
(live today). Reassignment is advised, not forced.

**PO-04 — content plan lifecycle.** From Draft the only moves are Internal review or Archived; from Internal
review: Client review, Draft, Archived; from Client review: Approved, Internal review, Archived; from Approved:
Client review, Archived; from Archived: Draft. Any other move is refused by the API (409) and never offered by
the UI. Client-only accounts do not receive Draft or Internal review plans (list or by id).

**PO-05 — automation tasks.** Generated tasks show "Automation" as creator, are assigned (and given an approver)
from the responsibility matrix, and a second trigger while an open generated task exists records a Skipped run
instead of a new task.

**PO-06 — Scheduled.** An approved post offers "Schedule" with a date; it moves to Scheduled, logs and notifies;
publishing works from Approved and Scheduled; the board's Scheduled column fills from new data.

**PO-07 — notifications.** The inviting Account Manager is notified when an invitation is created and when it is
accepted; a client's Account Managers are notified when a monthly report is generated; each opens the right page.

**PO-08 — client changes mind.** (Recommended: no change.) The client's post panel offers Approve / Request
changes / Reject only while Ready for client; an approved post shows "You approved this post".

**PO-09 — leads model.** Leads are not reachable from the client portal; the API refuses lead writes from
client-only accounts; no "convert to client" action exists.

**PO-10 — calendar.** My work, Leads and the dashboard put a task or follow-up in the same "today / overdue /
this week" bucket for the same record regardless of the viewer's browser time zone (Asia/Amman by default).

**PO-11 — lead assignees.** The lead "Assigned to" pickers (create and detail) list only members holding Account
Manager, Supporter or Sales Agent; the current assignee stays listed even if they no longer qualify; the API
refuses any other assignee (400). Switch: `leadAssigneesMustWorkLeads`.

**PO-12 — plan status control.** On the plan page, Account Manager, Supporter and Social Media Manager see
"Move to …" offering only the moves PO-04 allows; others see the read-only badge; a refused move shows the API's
message and leaves the status unchanged.
