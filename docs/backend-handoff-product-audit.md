# Backend handoff — product and workflow audit (non-financial)

**For:** Backend Developer · **From:** Frontend · **Date:** 1 December 2026 (revision 2: prioritised)
**Frontend state:** branch `claude/solu1ions-crm-audit-2f69d4` (from `develop` 0501490), uncommitted
**Backend source read:** `manaf88/CRM-PLATFORM`, branch `task-draft` at `71758a5` (read-only). The deployed
commit is not established; everything below is true of that branch.

These came out of the end-to-end workflow audit in `docs/product-audit-2026-12-01.md`. Each section is one
ticket. Items marked **PO** need a Product Owner decision first (`docs/product-decisions-2026-12-01.md`); their
expected behaviour is written for the *recommended* option, which is **not yet approved**. No backend code,
DTO, entity, migration or configuration was changed, and **nothing below has been tested against production
or any deployed API**: every "current behaviour" is read from source at `71758a5`. Existing handoffs remain
open as written: dashboard D-1…D-5 (`backend-handoff-operations-dashboard-kpis.md`), link paths and new roles
(`backend-handoff-link-paths-and-video-roles.md`), and the seams list (`backend-handoff-frontend-seams.md`).

## Priority

**P0 — security and data integrity. Fix first; no product decision is needed to start. (BE-03 needs PO-01 for
its final scope, but the containment below is safe to build now.)**

| ID | Area | Summary | Why P0 |
|---|---|---|---|
| BE-01 | Posts | Internal post comments are returned to client accounts | Confidential agency data reaches the client |
| BE-02 | Posts | `PATCH /posts/:id` can set any status, skipping client approval and the audit trail | Invalid state transitions; "published without the client's yes" is possible |
| BE-03 | Access | Client accounts can read tasks (with comments), leads (with notes), campaign budgets and the staffing matrix | Confidential internal business data reaches the client |

*Re-rated from the first revision:* BE-02 and BE-03 were P1. Under the audit brief's definitions (incorrect
state transitions; data exposure across the agency/client boundary) they are P0.

**P1 — core workflow and session reliability**

| ID | Area | Summary | PO? |
|---|---|---|---|
| BE-04 | Tasks | A task with an approver can be closed as Done without review; anyone internal can cancel any task | PO-02 |
| BE-05 | Members | No guard against removing the last Account Manager or yourself; removal hands nothing on | PO-03 |
| BE-06 | Auth | One refresh token per user: a second device (or a browser without Web Locks) signs the user out (F-8) | — |
| BE-07 | Platform | `TRUST_PROXY` exists in code; confirm it is set on the server and nginx forwards the address (F-9) | — |

**P2 — workflow correctness**

| ID | Area | Summary | PO? |
|---|---|---|---|
| BE-08 | Leads | A lead can be assigned to somebody who cannot work leads | PO-09 / PO-11 |
| BE-09 | Content plans | No transition rules, no client approval, draft plans visible to clients | PO-04 / PO-12 |
| BE-10 | Automations | Generated tasks are "created by" the triggering person, assigned to the oldest member, duplicated | PO-05 |
| BE-11 | Posts | `SCHEDULED` has no writer | PO-06 |

**P3 — polish**

| ID | Area | Summary | PO? |
|---|---|---|---|
| BE-12 | Posts | A client can post an `isInternal: true` comment | — |
| BE-13 | Notifications | `INVITATION_CREATED`, `INVITATION_ACCEPTED`, `REPORT_CREATED` are never emitted | PO-07 |
| BE-14 | Tasks | No `approverId` filter ("reviews held by") on the task list | — |

## Urgent: verify what the deployed API actually does

The P0 findings come from source code, not from the running system. Before anything else, establish whether
**deployed client accounts can receive internal post comments or read internal business data today**:

1. **Which commit is deployed** on each environment (`git rev-parse HEAD` on the API host, or the build
   artefact's tag). If it is older than the code read here, re-check the three P0 handlers on that commit.
2. **Read-only checks, run by the backend owner on the server** (no writes; no client data leaves the server):
   - `SELECT count(*) FROM post_comments WHERE is_internal = true;` — if 0, BE-01 has not exposed anything
     yet, but it will as soon as somebody writes an internal note.
   - `SELECT count(*) FROM company_memberships WHERE status = 'ACTIVE' AND roles && ARRAY['CLIENT_OWNER','CLIENT_REVIEWER']::company_memberships_role_enum[];`
     — whether any client account exists that could have called these endpoints. (Table and column names
     are as in the entities at `71758a5`; adjust them to the deployed schema.)
   - The API access log, for client accounts calling `/comments`, `/tasks`, `/leads`, `/campaigns` or
     `/responsibility-*` — whether it has already happened.
3. **If client accounts exist on production,** treat BE-01 and BE-03 as live exposure: ship BE-01 first (a
   one-line filter), and consider pausing client-portal invitations until the BE-03 containment lands.

The frontend team has **not** run any of this and has not called production for this audit.

## Reproducing the P0 findings in an isolated environment

Use a local stack per the API's own `docs/TEST-FLOW.md` §1 (`docker compose up -d postgres redis minio`, then
`npm run start:dev`; the bootstrap admin comes from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`).
Never against production. With `API=http://localhost:3000/api` and `jq` available:

```bash
# 0. Sign in as the bootstrap admin
ADMIN=$(curl -s $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@solutions.local","password":"<bootstrap password>"}' | jq -r '.accessToken // .data.accessToken')
H() { echo "authorization: Bearer $1"; }

# 1. A client, an Account Manager on it, and a Client Owner by invitation
CID=$(curl -s $API/companies -H "$(H $ADMIN)" -H 'content-type: application/json' -d '{"name":"Repro Client"}' | jq -r '.id // .data.id')
AMID=$(curl -s $API/users -H "$(H $ADMIN)" -H 'content-type: application/json' \
  -d '{"fullName":"Repro AM","email":"am@repro.test","password":"TestPass123!@#"}' | jq -r '.id // .data.id')
curl -s $API/companies/$CID/members -H "$(H $ADMIN)" -H 'content-type: application/json' \
  -d "{\"userId\":\"$AMID\",\"roles\":[\"ACCOUNT_MANAGER\"]}" >/dev/null
AM=$(curl -s $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"am@repro.test","password":"TestPass123!@#"}' | jq -r '.accessToken // .data.accessToken')
TOKEN=$(curl -s $API/companies/$CID/invitations -H "$(H $AM)" -H 'content-type: application/json' \
  -d '{"email":"owner@repro.test","role":"CLIENT_OWNER"}' | jq -r '.invitationToken // .data.invitationToken')
curl -s $API/auth/accept-invitation -H 'content-type: application/json' \
  -d "{\"token\":\"$TOKEN\",\"fullName\":\"Repro Owner\",\"password\":\"TestPass123!@#\"}" >/dev/null
OWNER=$(curl -s $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"owner@repro.test","password":"TestPass123!@#"}' | jq -r '.accessToken // .data.accessToken')

# 2. A post with one internal and one normal comment, sent to the client (as the AM)
PID=$(curl -s $API/companies/$CID/posts -H "$(H $AM)" -H 'content-type: application/json' \
  -d '{"title":"Repro post","contentType":"POST","platform":"INSTAGRAM"}' | jq -r '.id // .data.id')
curl -s $API/companies/$CID/posts/$PID/comments -H "$(H $AM)" -H 'content-type: application/json' \
  -d '{"comment":"INTERNAL: do not show the client","isInternal":true}' >/dev/null
curl -s $API/companies/$CID/posts/$PID/comments -H "$(H $AM)" -H 'content-type: application/json' \
  -d '{"comment":"Visible to the client","isInternal":false}' >/dev/null
curl -s -X POST $API/companies/$CID/posts/$PID/submit-review -H "$(H $AM)" -H 'content-type: application/json' -d '{}' >/dev/null
```

- **BE-01:** `curl -s $API/companies/$CID/posts/$PID/comments -H "$(H $OWNER)" | jq` → *today (per source):*
  both comments, the internal one included.
- **BE-02:** create a second post as the AM (it starts as `DRAFT`), then
  `curl -s -X PATCH $API/companies/$CID/posts/$PID2 -H "$(H $AM)" -H 'content-type: application/json' -d '{"status":"PUBLISHED"}'`
  → *today:* 200 and the post reads `PUBLISHED`; `GET …/posts/$PID2/approval-logs` has no entry; the client was
  never asked.
- **BE-03:** as the AM, create a task (`POST …/tasks` with `title` and `taskTypes: ["DESIGN"]`) and comment on it,
  and a lead (`POST …/leads` with `name` and `source: "MANUAL"`) with a note. Then, as `$OWNER`:
  `GET …/tasks`, `GET …/tasks/:id/comments`, `GET …/leads`, `GET …/leads/:id/notes`, `GET …/campaigns`,
  `GET …/responsibility-assignments/matrix` → *today:* 200 with data on each.

(Response envelopes may wrap payloads in `data`; the `jq` filters above try both. Field names follow the DTOs at
`71758a5`.)

---

## BE-01 · Internal post comments reach client accounts (P0)

**Endpoints:** `GET /api/companies/:companyId/posts/:postId/comments` (`PostApprovalsController` →
`PostApprovalsService.findComments`). Also check any other response that embeds comment bodies.

**Current behaviour (source, `71758a5`).** `findComments` returns every row for the post —
`where: { companyId, postId }`, with no `isInternal` condition — to any active member. The controller allows
`CLIENT_OWNER` and `CLIENT_REVIEWER`. The client app hides internal comments (`PostDetailPage.tsx`), but the
full list is in the response the client's browser receives.

**Expected secure behaviour.** For a *client-only* caller (every role on the client is `CLIENT_OWNER` or
`CLIENT_REVIEWER`, and not a platform admin), return only `isInternal = false`. Staff, including somebody who
holds a client role *and* an agency role on the same client, get the full list. Reuse the existing
`ContentPostsService.isClientOnlyMember` logic rather than adding a second definition.

**Roles affected.** Exposed to: Client Owner, Client Reviewer. Unaffected: every agency role, platform admins.

**Acceptance criteria.**
- Given a post with one internal and one normal comment, a Client Owner and a Client Reviewer each receive only
  the normal comment.
- A Designer, an Account Manager and a platform admin receive both.
- A person holding `CLIENT_OWNER` + `DESIGNER` on the client receives both.
- No other field (comment count, latest-comment preview) leaks the internal text.

**Regression tests required.**
- Service test: `findComments` filters internal rows for a client-only caller, and not for staff, mixed roles or
  a platform admin.
- e2e (supertest): the reproduction above, asserting the Client Owner response contains no `isInternal: true`
  row and the AM response contains both.
- A guard against regressions: one shared `visibleComments(caller)` helper, with its own test, used by every
  endpoint that returns `PostComment[]`.

---

## BE-02 · `PATCH /posts/:id` bypasses the approval state machine (P0)

**Endpoints:** `PATCH /api/companies/:companyId/posts/:postId` (`ContentPostsController.update` →
`ContentPostsService.update`, `UpdateContentPostDto`).

**Current behaviour (source).** `UpdateContentPostDto` declares `status?: ContentPostStatus`, and the service
does `if (dto.status !== undefined) post.status = dto.status`. Account Manager, Supporter and Social Media
Manager may call it. That moves a post from any status to any status — `DRAFT → APPROVED`, `DRAFT →
PUBLISHED`, `CANCELED → READY_FOR_CLIENT` — with no client decision, no approval log, no notification and no
staged-task gate. The frontend strips `status` from every edit, so the UI never does this; any other API
caller can.

**Expected secure behaviour.** Status changes only through the approval endpoints (`submit-review`, `approve`,
`request-changes`, `reject`, `publish`), which already enforce source states, roles, logs and notifications.
Remove `status` from `UpdateContentPostDto` (the global `forbidNonWhitelisted` pipe then answers 400), or
reject it when it differs from the current status. If Scheduled needs a writer, give it its own endpoint
(BE-11).

**Roles affected.** Can misuse it today: Account Manager, Supporter, Social Media Manager, platform admins.
Harmed: Client Owner and Client Reviewer, whose approval is the step that is skipped.

**Acceptance criteria.**
- `PATCH …/posts/:id { "status": "PUBLISHED" }` on a `DRAFT` post → 400; the post stays `DRAFT`; no approval
  log is written.
- `PATCH` with content fields only (caption, title, `scheduledAt`) → 200, status unchanged.
- Every approval endpoint behaves exactly as before.

**Regression tests required.**
- DTO/validation test: `status` is rejected on update.
- e2e: the BE-02 reproduction returns 400; a content-only edit returns 200.
- e2e: the full approval path (submit → approve → publish) still works and writes one log entry per step.

---

## BE-03 · Client accounts can read internal business data (P0; final scope **PO-01**)

**Endpoints (all GET, all currently allowed for `CLIENT_OWNER` / `CLIENT_REVIEWER`):**
- `TasksController`: `/tasks`, `/tasks/my`, `/tasks/:taskId`, `/tasks/:taskId/comments`,
  `/tasks/:taskId/activity-logs` — `TASK_VIEW_ROLES` includes both client roles.
- `LeadsController`: `/leads`, `/leads/:leadId`, `/leads/:leadId/notes`, `/leads/:leadId/status-history` — no
  `@CompanyRoles` on these reads (any active member).
- `CampaignsController`: `/campaigns`, `/campaigns/:campaignId`, `/campaigns/:campaignId/overview` —
  `CAMPAIGN_VIEW_ROLES` includes both client roles; the entity carries `budget` and `currency`.
- Responsibility areas and assignments, including `/responsibility-assignments/matrix` —
  `RESPONSIBILITY_VIEW_ROLES` includes both client roles.
- (Attachment lists on tasks, leads, campaigns and brand profiles are already internal-only — correct, no change.)

**Current behaviour (source).** 200 with full data for client accounts on every route above. The client portal
hides these pages (`AgencyRoute`), which is not an access control.

**Expected secure behaviour.**
- *Containment, safe to build now* (no business rule beyond "internal work notes are internal"): client-only
  callers get **403** on task comments and activity logs, and on lead notes and status history.
- *Final scope, after PO-01 (recommended option A):* client-only callers also get 403 on task lists and detail,
  lead lists and detail, and the responsibility matrix; campaign reads omit `budget` and `currency`.
- Implement it as one guard or helper ("client-only caller") applied to these routes, not by editing each role
  list by hand. Staff who also hold a client role on the same client are unaffected.

**Roles affected.** Exposed to: Client Owner, Client Reviewer. Unaffected: agency roles, platform admins.

**Acceptance criteria.**
- Containment: as a Client Owner, `GET /tasks/:id/comments`, `/tasks/:id/activity-logs`, `/leads/:id/notes` and
  `/leads/:id/status-history` → 403; as a Designer → 200.
- After PO-01 option A: as a Client Owner, `GET /tasks` → 403, `GET /leads` → 403,
  `GET /responsibility-assignments/matrix` → 403, `GET /campaigns/:id` → 200 without `budget`/`currency`,
  `GET /posts` → 200 without Draft/Internal review (unchanged).
- A person with `CLIENT_OWNER` + `ACCOUNT_MANAGER` on the client → 200 everywhere, budget included.

**Regression tests required.**
- Guard unit test covering client-only, staff, mixed-role and platform-admin callers.
- e2e: one case per endpoint above, for a Client Owner and for a Designer (table-driven is fine).
- A test that enumerates every `GET` route whose `@CompanyRoles` includes a client role, so that adding one is
  a deliberate, reviewed change.

---

## BE-04 · Review can be skipped; any member can cancel any task (P1, **PO-02**)

**Affected:** `PATCH /tasks/:id/status` (`TasksService.updateStatus`, `TASK_WORK_ROLES`).

**Current behaviour.**
1. On a task **without steps** that has an approver, any internal member can move it `TODO`/`IN_PROGRESS`
   → `DONE`. Only `IN_REVIEW` is protected (`assertStatusIsNotReviewOwned`), so the approver never sees it.
   The task counts as completed in the dashboard.
2. On **any** task, step flow included, any internal member of the client — not only its creator, its
   people or an assigner — can set `CANCELED`. Cancelling a flow stops every remaining step.

**Business impact.** The approval gate the product is built around can be bypassed by the doer, and a
copywriter can cancel a design task they have nothing to do with. The audit trail records it, but nothing
prevents it.

**Expected (recommended option of PO-02).**
- A task with an `approverId` reaches `DONE` only through `approve` (409 `REVIEW_ACTIONS_ONLY` on a status
  write to `DONE`). A task without an approver keeps today's behaviour.
- `CANCELED` is allowed for the task's creator, `TASK_ASSIGN_ROLES` and platform admins; others get 403.

**Acceptance.** As the assignee of a task with an approver: status → `DONE` is 409 and the task is unchanged;
submit → approve still closes it. As a Copywriter not on a task: status → `CANCELED` is 403. As its creator or
an Account Manager: 200.

**Frontend once deployed:** drop `DONE` from the status menu when the task has an approver, and gate Cancel
to the same roles. Not done now: the frontend would otherwise be setting the rule.

---

## BE-05 · Member removal: no last-manager guard, nothing handed on (P1, **PO-03**)

**Affected:** `DELETE /companies/:companyId/members/:membershipId` (`MembershipsService.remove`, which sets
`SUSPENDED`), and `PATCH /members/:id { status: 'SUSPENDED' }`.

**Current behaviour.** Any Account Manager may remove any member, themselves and the last Account Manager
included. Removal keeps history (good) but does nothing about the person's open work: live task steps,
reviews they are the approver of, and open leads stay assigned to somebody who can no longer act. Nobody is
told.

**Frontend now (this branch):** Remove is not offered on your own row, and the confirmation lists the open
tasks and leads the person still holds on the client (`MemberHoldingsNotice`). That is advice, not a guard.

**Expected.**
- 409 `LAST_ACCOUNT_MANAGER` when the removal or suspension would leave the client with no active Account
  Manager or Supporter (platform admins may override with an explicit flag if the PO wants it).
- 409 `CANNOT_REMOVE_SELF` for a non-admin removing their own membership.
- Recommended (PO-03): the response, or a pre-check `GET /members/:id/holdings`, returns
  `{ openTaskSteps, heldReviews, openLeads }` so the UI can require reassignment or confirm.

**Acceptance.** Removing the only Account Manager → 409 and the membership stays `ACTIVE`; removing a second
Account Manager → 200.

---

## BE-06 · One refresh token per user signs out other tabs and devices (P1, release finding F-8)

**Affected:** `AuthService.refresh` (single `refreshTokenHash` per user, cleared on a mismatch).

**Current behaviour.** Two tabs refreshing at the same moment send the same cookie; the second is refused and
clears the hash, signing the user out everywhere. Signing in on a second device ends the first session at its
next refresh.

**Frontend now (this branch):** every tab queues its refresh on a shared Web Lock (`http.ts`,
`REFRESH_LOCK_NAME`), so tabs in one browser no longer race; a regression test reproduces the race and shows it
fixed. Different browsers and devices are still affected, and browsers without the Web Locks API keep the old
behaviour.

**Expected.** Either store refresh tokens per session/device (a table keyed by token id), or accept the
previous token for a short grace window (e.g. 30 s) after rotation. Do not clear all sessions on a single
mismatch unless reuse is detected outside the grace window.

**Acceptance.** Two refreshes with the same cookie 100 ms apart both return 200. Signing in on device B does
not end device A's session.

---

## BE-07 · `TRUST_PROXY` on the server and per-address throttling (P1, release finding F-9)

**Update since `docs/data-sync-phase1.md`:** at `71758a5`, `main.ts` sets `trust proxy` from a `TRUST_PROXY`
environment variable (number of proxy hops; off when unset). The code side is therefore done; what is still
unknown is the **deployment**: which commit runs on the API host, whether `TRUST_PROXY=1` (one nginx) is set
there, and whether nginx sends `X-Forwarded-For` (`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`).

**Acceptance.** On the deployed API, two requests from two different client addresses each start their own
`X-RateLimit-Remaining` count at 99 on the same endpoint. Until that is confirmed, the data-sync polling stays
undeployed and the 5-logins-a-minute limit may be shared by every user. This audit added **no** polling (the
removal check runs once, only while its dialog is open).

---

## BE-08 · Leads can be assigned to people who cannot work them (P2)

**Affected:** `LeadsService.validateAssignedUser` (create, update).

**Current behaviour.** Any active member is accepted — a Designer, Copywriter or the client's own contact.
They receive `LEAD_ASSIGNED`, but cannot update the lead (`PATCH` is Account Manager, Supporter, Sales Agent,
Client Owner), and the frontend's lead pages are closed to them.

**Frontend now (this branch):** the assignee pickers offer only members who hold Account Manager, Supporter
or Sales Agent (whoever holds the lead now stays listed).

**Expected.** 400 `ASSIGNEE_CANNOT_WORK_LEADS` when the assignee holds none of the roles allowed to update a
lead (keep `CLIENT_OWNER` only if PO-01 keeps clients in the pipeline).

---

## BE-09 · Content plans: no lifecycle, no client approval, drafts visible to clients (P2, **PO-04**)

**Affected:** `ContentPlansService.update` (`contentPlan.status = dto.status`), `findAll`, `findOne`.

**Current behaviour.** Any status can be set from any status. There is no endpoint for the client to approve
or comment on a plan, so `CLIENT_REVIEW` and `APPROVED` are recorded by the agency. Client accounts receive
plans in every status, including `DRAFT` and `INTERNAL_REVIEW` (posts in those statuses are hidden from them;
plans are not).

**Frontend now (this branch):** the plan status is shown (badge and meaning) on the list and the plan page,
read-only. A status control waits for PO-04 / PO-12, so that the frontend does not set the transition rules.

**Expected (recommended option of PO-04).** Client-only callers do not receive `DRAFT`/`INTERNAL_REVIEW`
plans (404 by id, filtered from the list), the same rule as posts. If the PO wants client approval of plans,
add `POST /content-plans/:id/approve|request-changes` mirroring the post endpoints, with a log and
notifications.

---

## BE-10 · Automation-created tasks: creator, assignee and duplicates (P2, **PO-05**)

**Affected:** `AutomationEngineService.executePostChangesRequestedRule`, `executeLeadBecameInterestedRule`.

**Current behaviour.**
- The task is created with `input.currentUser` — the person whose action fired the rule. When a Client Owner
  requests changes, the generated internal tasks are "created by" the client and the `TASK_ASSIGNED`
  notification names them as the actor.
- The assignee is the oldest active member holding the first matching role (`findFirstUserByRoles`), not the
  responsibility matrix or the post's own stage people.
- The tasks have no approver and no steps, so the assignee meets `APPROVER_REQUIRED` on submit.
- A post that bounces twice gets two more pairs of tasks; nothing checks for an open one.

**Expected (recommended option of PO-05).** Create as a system actor (null `createdById` plus
`metadata.automationRuleId`), resolve the assignee and approver through `resolve-approver` / the matrix, and
skip (run status `SKIPPED`, reason `OPEN_TASK_EXISTS`) when an open generated task already exists for the
same post or lead.

---

## BE-11 · `SCHEDULED` has no writer (P2, **PO-06**)

Nothing in the API moves a post to `SCHEDULED` except `PATCH /posts/:id { status }` (BE-02), which the
frontend no longer uses. The frontend records the planned date only (`scheduledAt`) and treats a scheduled
post as an approved post with a date. Either add `POST /posts/:id/schedule { scheduledAt }` (from `APPROVED`)
or retire the status; until then the "Scheduled" board column and stage tile fill only from old data.

---

## BE-12 · A client can write an internal comment (P3)

`POST /posts/:id/comments { isInternal: true }` is accepted from Client Owner and Client Reviewer. Their own
comment then disappears from their view and notifies staff as "New internal comment". Expected: ignore or
reject `isInternal` from client-only callers.

---

## BE-13 · Notification types that are never sent (P3, **PO-07**)

`INVITATION_CREATED`, `INVITATION_ACCEPTED` and `REPORT_CREATED` are in the enum (and in the API's own
`docs/TEST-FLOW.md` §S13 table) but no service emits them. The frontend already renders and routes all three
(invitations → Members, reports → the report). Either emit them (to the inviting Account Manager; to Account
Managers of the client when a monthly report is generated) or drop them from the enum and the test flow.

---

## BE-14 · No "reviews held by" filter (P3)

`FindTasksQueryDto` has `assignedToId` (which already includes reached steps) but no `approverId`. The
member-removal check therefore cannot count reviews a person is the approver of; the admin-only dashboard
widget is the only source. Add `approverId` (matching the task's or a live step's approver) to the task list
query.

---

## Delivery order (suggested)

1. Verify the deployed commit and run the read-only checks above.
2. BE-01, BE-02 and the BE-03 containment (P0; no PO input needed).
3. BE-06, BE-07 (session and throttling; no PO input needed).
4. PO decisions PO-01…PO-03, then the rest of BE-03, BE-04, BE-05.
5. BE-08 (after PO-09 / PO-11), BE-12, BE-14 (small).
6. PO-04…PO-07 and PO-12, then BE-09, BE-10, BE-11, BE-13.
