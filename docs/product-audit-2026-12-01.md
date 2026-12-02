# Solu1ions CRM — product and workflow audit, remediation and QA (non-financial)

**Date:** 1 December 2026 · **Branch:** `claude/solu1ions-crm-audit-2f69d4` (fast-forwarded to `origin/develop` 0501490)
**Backend read:** `manaf88/CRM-PLATFORM` `task-draft` at `71758a5`, read-only clone. Deployed commit not established.
**Scope:** every module except Finance. Finance is not on `develop` (it lives on `feat/finance-module-phase1`); no
finance file was opened for change. No backend file, live API or production data was touched. Nothing pushed.

**Companion documents:** backend tickets in `docs/backend-handoff-product-audit.md` (BE-01…BE-14, prioritised in
revision 2); Product Owner decision review in `docs/product-decisions-2026-12-01.md` (PO-01…PO-12). Earlier audits
are not repeated: UI/accessibility (`frontend-audit-2026-10-28.md`), contract (`backend-contract-audit.md`),
dashboard KPIs (`operations-dashboard-kpi-audit.md`, D-1…D-5), data sync (`data-sync-phase1.md`), release
(`release-frontend-production-v1.md`, F-1…F-9).

**Evidence labels used below.** *Code* = read in frontend and backend source. *Demo* = exercised in the browser in
demo mode (simulated backend). *Unit* / *E2E* = automated test in this repository against mocks or the demo
backend. *Live* = against a real API — **none in this audit**: there is no staging environment or test account.

---

## A. Executive product assessment

**Overall health: good frontend, with the product's real risks sitting in the API's rules.** The frontend is
mature: strict TypeScript, 900 unit tests and ~190 E2E tests at the start, careful role mirroring, company-scoped
cache keys, and earlier audits closed. Tracing the business workflows end to end found no frontend P0, but it did
find places where the UI offered a step that leads nowhere, a workflow field nobody could change, and a
session race — fixed here — and a set of API rules that let users step around the workflows the product is
built on, which only the backend can close.

**Major operational risks (in order).**
1. **Client confidentiality is enforced by the UI, not the API** (BE-01, BE-03). Internal post comments are in
   the response a client's browser receives, and client accounts can read tasks, leads, campaigns and the
   staffing matrix through the API. *P0/P1, backend.*
2. **The approval workflows can be bypassed through the API** (BE-02, BE-04). A post can be set to Approved or
   Published by a plain edit, and a task with an approver can be closed as Done by its doer. The UI does not
   offer either; the API allows both. *P1, backend + PO.*
3. **People leaving strands work** (BE-05). Removing or suspending a member hands nothing on; nothing stops the
   last Account Manager being removed. *P1; frontend now warns, backend must guard.*
4. **Sessions and rate limits** (BE-06, BE-07). One refresh token per user, and per-address throttling that may
   be shared by every user behind nginx. The same-browser half of the first is fixed in the frontend here.

**Readiness by module** (frontend / backend contract / verified live):

| Module | Frontend | Backend rules | Live-verified | Notes |
|---|---|---|---|---|
| Authentication & sessions | Ready | Gaps (BE-06, BE-07) | No | Cross-tab refresh lock added here |
| Employees, clients, members | Ready (fix MEM-01) | Gaps (BE-05) | No | |
| Roles & permissions | Ready | Wider than UI (BE-03) | No | 13 company roles + 3 platform roles mirrored |
| Leads & pipeline | Ready (fix LEAD-01) | Gap (BE-08) | No | |
| Tasks, steps, approvals | Ready | Gap (BE-04) | No | Parallel steps verified against code |
| Content plans | Ready (fix PLAN-01) | Gap (BE-09) | No | Status was unchangeable before this branch |
| Content posts & client review | Ready | Gaps (BE-01, BE-02, BE-11) | No | |
| Campaigns | Ready | Budget visible to clients (BE-03) | No | |
| Brand profile, AI Studio | Ready | Policy narrower in UI (documented) | No | AI mock mode on backend |
| Notifications & activity | Ready | 3 types never sent (BE-13) | No | |
| Operations dashboard & reports | Ready | D-1…D-5 open | No | |
| Responsibilities & automations | Ready | Automation actor/assignee (BE-10) | No | |
| Files & attachments | Ready (switches off) | Pending deploy of 144564a | No | |
| Navigation & experience | Ready (fix HOME-01) | — | Demo | |

---

## B. Operational model and end-to-end workflow matrix

### B.1 The model, as documented and as coded

| Concept | Rule (source) |
|---|---|
| Tenant | "Company" in the API = a **client** of the agency. Solu1ions itself is never a selectable client. Every business record is client-scoped (`/companies/:companyId/…`). *Code, backend TEST-FLOW §0* |
| Account types | Platform role `SUPER_ADMIN` / `AGENCY_ADMIN` (bypass every company check, act on anyone's behalf, logged under their own name) or `USER`. *Code* |
| Membership | One row per person per client, `roles[]` (any role wins), `ACTIVE` / `SUSPENDED`. Removal = suspension; history kept. *Code* |
| Company roles | Agency: Account Manager, Supporter (= AM), Social Media Manager, Copywriter, Designer, Art Director, Marketing Manager (= AD), Video Editor, Videographer (= Designer), Software Developer (tasks/files only), Sales Agent. Client: Client Owner, Client Reviewer. Video and Supporter/Marketing/Developer roles are behind per-environment switches until 5b962b8/144564a is deployed. *Code, `roleReleases.ts`* |
| Client portal | A person whose every role on a client is client-side sees Home, Posts (not Draft/Internal review), Content plans, Brand profile, Reports (Client Owner), Notifications. Everything else is agency-only (`AgencyRoute`). *Code* |
| Leads | A client's sales pipeline worked by the agency (Sales Agent / AM / Supporter). Leads are not converted into agency clients; WON/LOST close them. *Code; PO-09* |
| Tasks | Either a step flow (any task with assignee rows: sequential steps, parallel people per step, one optional approver per step, individual Start/Submit, step goes to its approver only when all submitted) or a legacy single assignee + approver. Admin may act on behalf. *Code, parallel-steps guide* |
| Posts | Draft → (staged tasks must be closed) → Ready for client → Approved / Changes requested / Canceled → Published (with URL). Approve/changes/reject: Client Owner, Client Reviewer, AM, Supporter. Submit/publish: AM, Supporter, SMM. *Code* |
| Content plans | Month container for posts. Status DRAFT/INTERNAL_REVIEW/CLIENT_REVIEW/APPROVED/ARCHIVED, free transitions, agency-recorded. *Code; PO-04* |
| Notifications | 21 types; task, post and lead events; 24 h / 48 h review reminders; deep links per entity; read/unread; 30 s sync per visible tab. *Code* |

### B.2 Workflow matrix

| # | Workflow | Start | Roles | Main steps | Expected outcome | Current implementation | Issues | Verification |
|---|---|---|---|---|---|---|---|---|
| W1 | Set up a client | Admin › Clients | Super/Agency Admin, AM | Create client → put employees on it with roles → AM invites client contacts → matrix | Staff see the client; contacts join by link | Complete. Invitations limited to invitable roles; link built by the frontend | MEM-01 (fixed), BE-05 | Code, Unit, existing E2E |
| W2 | Lead to close | Leads › New lead | Sales Agent, AM, Supporter | Create (duplicate warning) → assign → status moves with notes → follow-up dates → WON (value) / LOST (reason) | Pipeline accurate; owner notified | Complete; overdue/adrift buckets; LEAD_BECAME_INTERESTED automation | LEAD-01 (fixed), BE-08, PO-09, PO-10 | Code, Unit, Demo |
| W3 | Plan a month | Content plans | AM, Supporter, SMM | Create plan (or AI apply) → add posts → staged tasks per post → status of plan | Plan tracks progress and agreement | Posts and progress complete. **Plan status could not be changed** | PLAN-01 (fixed), BE-09, PO-04 | Code, Unit, E2E |
| W4 | Parallel task step | Tasks › New task | AM, Supporter, SMM, AD, MM create; any internal works | Steps with people → each Starts/Submits → "waiting for teammates" → approver approves / requests changes (per person) → next step | Each person's clock; step closes when all submit and approver agrees | Mirrors API rules (`taskSteps.ts`); admin on behalf asks "for whom" | BE-04, PO-02 (approval bypass via status, cancel rights) | Code, Unit (parallelStepsContract), E2E (task-steps) |
| W5 | Post to client and back | Post detail | SMM/AM → Client → SMM/AM | Submit (gated by open stages) → client approves / requests changes / rejects → edit and resubmit → publish with URL | Nothing reaches the client unfinished; nothing publishes unapproved | UI correct; API can be bypassed by edit | BE-01, BE-02, BE-11, BE-12, POST-01 (fixed), PO-08 | Code, Unit, E2E (workflows) |
| W6 | Campaign | Campaigns | AM, Supporter, SMM manage; all read | Create → link posts/leads/tasks → overview → status | Overview reflects linked work | Complete | Budget readable by clients (BE-03) | Code, Demo |
| W7 | Remove / deactivate a person | Members / Employees | AM (remove), Admin (suspend, deactivate) | Confirm → access ends → history kept | Work handed on, client never left unmanaged | Deactivate warns about held reviews (admin). **Remove gave no warning and allowed self-removal** | MEM-01 (fixed), BE-05, BE-14, PO-03 | Code, Unit |
| W8 | Switch client | Topbar switcher, `?client=`, notification, My work | Staff on several clients | Switch → every page re-reads under the new client | No data from another client | Company-scoped query keys everywhere; client switch from notification/My work/KPI link | API-side client read scope (BE-03) | Code, existing Unit/E2E |
| W9 | Act from a notification | Bell / Notifications | All | Open → marked read → right client → record | Lands on the record, can act | Deep links for task/post/lead/report/member; client switched first | Lead notifications to people who could not open leads (fixed via LEAD-01) | Code, Unit, E2E |
| W10 | Dashboard KPI to records | Admin dashboard | Admins | Filter → tile → filtered list | List count equals tile | 6 of 9 exact; D-1…D-5 documented | D-1…D-5 open (backend) | Existing E2E (`dashboard-kpi.spec.ts`) |
| W11 | Session over a working day | Any page | All | Idle past expiry in two tabs → act | Stays signed in | Refresh deduplicated per tab only | **SESS-01 (fixed)**, BE-06 | Unit (race reproduced and fixed) |

---

## C. Issue register

Severity follows the brief (P0 critical … P3 low). Owner: FE = frontend (this branch), BE = backend developer,
PO = product decision.

| ID | Module | Sev | Business impact | Root cause | Owner | Status |
|---|---|---|---|---|---|---|
| BE-01 | Posts | P0 | Clients can read agency-internal comments | `findComments` returns `isInternal` rows to everyone | BE | Handed off |
| BE-02 | Posts | **P0** (rev. 2) | Approval can be skipped by an edit | `UpdateContentPostDto.status` | BE | Handed off (FE already strips it) |
| BE-03 | Access | **P0** (rev. 2) | Clients can read tasks, leads, campaigns (budget), matrix | View role lists include client roles; leads GET unguarded | BE + PO-01 | Handed off |
| BE-04 | Tasks | P1 | Review bypass; anyone internal cancels any task | Status endpoint protects only IN_REVIEW | BE + PO-02 | Handed off |
| BE-05 | Members | P1 | Client left with no AM; work stranded | No guard; removal = suspend only | BE + PO-03 | Handed off; FE warns |
| BE-06 | Auth | P1 | Second device/tab signs user out | One refresh token per user | BE | Handed off; FE mitigated (SESS-01) |
| BE-07 | Platform | P1 | Shared throttle may lock everyone out | Code reads `TRUST_PROXY` (71758a5); server setting and nginx header unconfirmed | BE (ops) | Re-raised (deploy blocker for sync) |
| **SESS-01** | Auth | P1 | Two tabs refreshing together signed the user out everywhere (F-8) | `refreshInFlight` de-duplicated per tab only | FE | **Fixed** |
| **PLAN-01** | Content plans | P1 | Plan status shown but unchangeable; every plan "Draft" forever; misleading list | No status control existed; the API has no transition rules | FE + PO-04/PO-12 | **Revised (rev. 2):** status shown read-only with its meaning; control withdrawn pending PO-04/PO-12 |
| **LEAD-01** | Leads | P1 | Lead assigned to a Designer/Copywriter/client contact: they get a notification they cannot open; lead is worked by nobody | Picker listed every active member | FE + PO-11 (+BE-08) | **Built, switched off** pending PO-11 (`leadAssigneesMustWorkLeads`, rev. 3) |
| **MEM-01** | Members | P1 | AM could remove themselves (immediate lock-out, possibly last AM); removal gave no hint of open work; no success feedback | No self-row guard, generic dialog, no toast | FE + PO-03 (+BE-05) | **Partly fixed (rev. 3):** held-work notice, self-removal warning, access re-read, toast live; self-row block switched off pending PO-03 |
| BE-08 | Leads | P2 | As LEAD-01, server side | Any active member accepted | BE | Handed off |
| BE-09 | Content plans | P2 | Draft plans visible to clients; no client approval | No lifecycle rules | BE + PO-04 | Handed off |
| BE-10 | Automations | P2 | Generated tasks "created by" the client; arbitrary assignee; duplicates | Engine uses triggering user and oldest member | BE + PO-05 | Handed off |
| BE-11 | Posts | P2 | "Scheduled" column fills only from old data | No writer for SCHEDULED | BE + PO-06 | Handed off |
| **HOME-01** | Client Home | P3 | Client Reviewer offered "Live overview" that opens "not part of your role" | Button not gated by `reports:view` | FE | **Fixed** |
| **POST-01** | Posts | P3 | Canceled post said "Rejected by the client" when an AM may have rejected it | Copy assumed the actor | FE | **Fixed** |
| PLAN-02 | Content plans | P3 | Plan status rendered as raw upper-case text, unsortable by stage | Plain pill | FE | **Fixed** (badge, stage sort) |
| BE-12 | Posts | P3 | Client can write an "internal" comment | `isInternal` accepted from clients | BE | Handed off |
| BE-13 | Notifications | P3 | Invitation and report notifications never arrive | Not emitted | BE + PO-07 | Handed off |
| BE-14 | Tasks | P3 | Cannot count reviews a leaving member holds | No `approverId` filter | BE | Handed off |
| OBS-01 | Platform | — | "App loads `/auth/me` and `/companies` twice" (data-sync report) | Measured on the dev server, which runs React StrictMode (effects twice); unconfirmed for a production build | FE | Not verified in this audit; check with a production build before acting |
| **UX-01** | All data tables | P2 | Pages with a wide table (Employees at ~1000 px, Leads/Tasks/Posts tables at 768 px) scrolled sideways | Visually hidden "Actions" header label escaped the table's scroller (scroller not positioned) | FE | **Fixed (rev. 3)** |
| **UX-02** | Tasks ↔ My work | P1 | A task started, closed or edited on its own page still read "To do / Start" on My work for up to 45 s; pressing Start then failed | Task-page actions refreshed the client's task cache but not My work's | FE | **Fixed (rev. 3)** |
| **UX-03** | Campaigns | P2 | Campaign status/search filters lost on Back; a filtered list could not be linked | Filters held in component state, unlike Tasks/Posts/Leads | FE | **Fixed (rev. 3)** |
| QA-01 | Dashboard E2E | — | Layout test failed on develop | Web-font swap during measurement | FE (test) | **Fixed (rev. 2)** |
| QA-02 | Calendar E2E | — | Keyboard test failed under load | Tabbed before posts rendered | FE (test) | **Fixed (rev. 2)** |
| UX-04 | Admin › client panel | P3 | Closing the client panel discards a typed rename or a half-filled "add member" without asking | Panel forms not wired to the discard guard used elsewhere | FE | Open (low impact; candidate for the next pass) |
| UX-05 | Notifications | P3 | Notification filters reset on reload/Back | Filters in component state | FE | Open (feed, not a work list; candidate for the next pass) |

**Confirmed correct (no change), selected:** post action availability per status and role; client-hidden post
statuses; internal-comment filter in the UI; step Start/Submit/Review/"waiting for teammates" and admin-on-behalf
rules against `tasks.service.ts`; IN_REVIEW excluded from the status menu; submit gate on open stages (409
`STAGES_OPEN`); approver picker excludes client roles; lead outcome fields (lost reason, deal value) only on
LOST/WON; responsibility `OTHER` label rule; company-scoped cache keys for every client record; notification
deep links switch client first; employee deactivation warns about held reviews.

---

## D. Frontend remediation

| ID | Before | After | Files | Tests added |
|---|---|---|---|---|
| SESS-01 | Each tab refreshed independently; two tabs refreshing together sent the same rotating cookie and the loser signed the user out everywhere | Every tab queues its refresh on a shared Web Lock (`growth-auth-refresh`); the second tab sends the rotated cookie. Falls back to the old behaviour where Web Locks are missing or refused | `src/lib/http.ts` | `src/lib/httpRefresh.test.ts`: refresh runs inside the lock; works when the lock is refused; works without Web Locks; **two-tab race reproduced (fails without the lock, passes with it)** |
| PLAN-01 / PLAN-02 | Plans list showed `DRAFT`-style raw text (or "—"); nothing could change it | **Rev. 2:** "Plan status" card on the plan page shows the badge and what the status means, read-only (the first revision's free status menu was withdrawn: no unrestricted transitions until PO-04/PO-12). List uses the badge and sorts by stage. New plans start as Draft in demo, as in the API | `src/types/domain.ts` (`ContentPlanStatus`), `src/utils/workflow.ts` (`PLAN_STATUSES`, `planStatusOf`), `src/pages/ContentPlanDetailPage.tsx`, `src/pages/ContentPlansPage.tsx`, `src/components/domain/StatusBadges.tsx`, `src/services/content.ts`, `src/services/demoStore.ts` | `src/utils/workflow.test.ts` (all statuses, fallback); `e2e/demo/content-plan-status.spec.ts` (status and meaning shown, **no control offered**; list badge; new plan is Draft) |
| LEAD-01 | Lead "Assigned to" listed every active member, client contacts included | Lists only members who can work leads (AM, Supporter, Sales Agent); whoever holds the lead now stays listed | `src/components/domain/AssigneeOptions.tsx` (`canHold`, `currentUserId`), `src/utils/leadFollowUp.ts` (`canWorkLeads`), `src/pages/LeadsPage.tsx`, `src/pages/LeadDetailPage.tsx` | `src/components/domain/AssigneeOptions.test.tsx` |
| MEM-01 | AM could press Remove on their own row; dialog said nothing about open work; no confirmation after | Own row reads "You" (admins still use Suspend). The dialog lists open tasks and open leads the person holds on the client (one request each, only while the dialog is open, no polling). Success toast. Staff list refreshed for pickers | `src/pages/MembersPage.tsx`, `src/components/domain/MemberHoldingsNotice.tsx` (new) | `src/pages/MembersPage.test.tsx` |
| HOME-01 | Client Reviewer saw "Live overview" → "not part of your role" | Button shown only with `reports:view` | `src/pages/ClientHomePage.tsx` | — (permission gate; covered by `roleMatrix.test.tsx` rules) |
| POST-01 | "Rejected by the client" | "Rejected. … the approval log shows who rejected it." | `src/utils/workflow.ts` | `src/utils/workflow.test.ts` |

**Deliberately not changed in the frontend** (would set policy or mask a backend defect): hiding `DONE` for tasks
with an approver and narrowing Cancel (BE-04/PO-02); hiding draft plans from clients (BE-09/PO-04 — the data
would still be served); offering client "retract approval" actions the API allows (PO-08). Finance: untouched.

---

## E. Backend developer handoff

See `docs/backend-handoff-product-audit.md` — 14 tickets with affected endpoints, current behaviour, expected
behaviour and acceptance criteria, and a suggested delivery order. Still open from earlier handoffs: dashboard
D-1…D-5; link paths and new roles (deploy of 5b962b8/144564a, guide-vs-code attachment rules, invitation
controller `@Body() dto: any`); the seams list.

---

## F. Product Owner decisions needed

Full decision review (current behaviour, options, implications, frontend/backend impact, priority): `docs/product-decisions-2026-12-01.md`.

| ID | Decision | Options (recommended first) | Blocks |
|---|---|---|---|
| PO-01 | What may a client account read? | **Posts, plans (not drafts), brand profile, reports (Owner), campaign names/status without budget**; nothing of tasks, leads or the matrix · or keep today's API breadth | BE-03 |
| PO-02 | Can a task with an approver be closed without review, and who may cancel a task? | **Only via approval; cancel = creator, assigners, admins** · or keep open to all internal roles | BE-04, FE follow-up |
| PO-03 | Removing a person who holds work | **Block removing the last AM/Supporter; warn with counts (done in FE); optional forced reassignment** · or warn only | BE-05 |
| PO-04 | Content plan lifecycle | Rev. 2: **agency-recorded statuses along a fixed map (forward one step, back one step, archive from any); hide Draft/Internal-review plans from clients** · or add client approve/request-changes for plans · or free statuses (withdrawn) | BE-09 |
| PO-05 | Automation-created tasks | **System actor, matrix-resolved assignee/approver, skip if an open one exists** · or keep oldest-member assignment | BE-10 |
| PO-06 | "Scheduled" post status | **Add a schedule action from Approved** · or retire the status | BE-11 |
| PO-07 | Invitation and report notifications | **Emit them** · or remove the types | BE-13 |
| PO-08 | May a client change their mind after approving? | The API allows request-changes and reject from Approved, approve from Changes requested; the UI offers review only on Ready for client. **Keep the UI narrow** · or expose the API's wider set | — |
| PO-09 | Leads model | Confirm leads are each client's prospects (no "convert to client"), and whether a Client Owner should work them (API yes, UI no) | BE-03, BE-08 |
| PO-10 | Calendar for "due today" | My work and Leads use the viewer's browser time zone; the dashboard uses the agency's (Asia/Amman). **Use the agency calendar everywhere** · or keep per-viewer | — |
| PO-11 | Confirm LEAD-01 | Lead assignees limited to roles that can work leads (implemented, one line to revert) | — |
| PO-12 | Plan status control | Rev. 2: read-only until decided. **Plan editors along the PO-04 transition map** · or AM only · or none until client approval exists | Plan status control |

---

## G. Final QA

**Test matrix (by module × concern).** ✔ = automated in this repository · D = demo walkthrough · C = code trace ·
— = not applicable · ✖ = not covered (see risks).

| Module | Roles/permissions | Positive/negative | Isolation | Transitions | Forms | Sync/refresh | Nav/URL | States | Responsive/theme | Keyboard/a11y | Live |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Auth & session | ✔ | ✔ | ✔ | — | ✔ | ✔ (SESS-01) | ✔ | ✔ | ✔ | ✔ | ✖ |
| Members & employees | ✔ (MEM-01) | ✔ | C | — | ✔ | — | ✔ | ✔ | ✔ | ✔ | ✖ |
| Leads | ✔ (LEAD-01) | ✔ | C | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ |
| Tasks & steps | ✔ | ✔ | C | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ |
| Content plans | ✔ (PLAN-01) | ✔ | C | ✔ | ✔ | — | ✔ | ✔ | ✔ | ✔ | ✖ |
| Posts & client review | ✔ | ✔ | ✔ | ✔ | ✔ | — | ✔ | ✔ | ✔ | ✔ | ✖ |
| Campaigns | C | D | C | D | ✔ | — | ✔ | ✔ | ✔ | ✔ | ✖ |
| Notifications | ✔ | ✔ | ✔ | — | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ |
| Dashboard & reports | ✔ | ✔ | ✔ | — | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✖ |
| Matrix & automations | C | ✔ | C | — | ✔ | — | ✔ | ✔ | ✔ | ✔ | ✖ |
| Files & attachments | ✔ | ✔ | ✔ (stub) | — | ✔ | — | — | ✔ | ✔ | ✔ | ✖ |

**Gate results (this branch, 1 December 2026).**

| Gate | Command | Result | Baseline (`develop` 0501490) |
|---|---|---|---|
| TypeScript | `npm run typecheck` | Pass | Pass |
| ESLint (0 warnings) | `npm run lint` | Pass | Pass |
| Unit | `vitest run` | **914 / 914** (87 files) | 900 / 900 |
| E2E, demo | `playwright --project=demo` (excl. evidence, a11y) | **306 passed, 2 skipped**, 0 failed | — |
| Accessibility (axe) | `e2e/demo/a11y.spec.ts` | **172 passed** | — |
| E2E, stubbed API (sync) | `playwright -c playwright.sync.config.ts` | Rev. 1: 48 passed, 1 failed (QA-01). **Final: 49 / 49 (§I)** | same test failed 3/3 |
| Production build + demo-free check | `npm run build` | Pass | — |

The 2 skips are the suite's own conditional skips (feature-switch variants), unchanged by this branch.

**QA-01 (pre-existing; resolved in revision 2 as a test defect).** `e2e/sync/dashboard-kpi.spec.ts` › "while
loading the grid holds its shape…" failed on untouched `develop` (3/3) and on this branch (2/3). Root cause: the
app loads Inter from Google Fonts with `display=swap`, so tiles first lay out in the fallback font and reflow
when Inter arrives; the test measured "loading" before the swap and "loaded" after, a font difference of up to
~34 px, not a loading shift. In isolation, with fonts settled, loading and loaded heights were equal in 6/6
runs. Fix: the test waits for the stylesheet and Inter to finish loading before its first measurement
(`fontsSettled`); the ≤ 1 px assertion is unchanged. Verified 5/5 repeated passes, and a deliberate mutation
(hiding the tile hint while loading) still fails the test (105 px), so the assertion is not weakened. Not a
product defect: the swap happens once per page load and is outside what this test checks.

**Regression tests added:** 14 unit tests (`httpRefresh.test.ts` ×5 including the two-tab race,
`MembersPage.test.tsx` ×3, `AssigneeOptions.test.tsx` ×3, `workflow.test.ts` ×3) and 2 E2E tests
(`content-plan-status.spec.ts`).

**Remaining risks.**
- No live verification: every result here is code, unit (mocked), demo (simulated backend) or stubbed-API E2E.
  The release doc's §5 live smoke (V-1/V-2) and a manual screen-reader pass are still outstanding.
- Client-role behaviour is verified by unit tests with mocked permissions; the demo has a single staff persona.
- The backend items above are open; in particular BE-01 should be fixed before any client is invited to production.

---

## H. Release readiness

| Layer | Status |
|---|---|
| **Frontend implementation** | Ready for review on this branch (see §I for revision 2 gates); no known frontend P0/P1 left open. Uncommitted. |
| **Backend integration** | Not ready: BE-01…BE-03 (P0) and BE-04…BE-07 (P1) open; deployed backend commit unknown; 5b962b8/144564a not confirmed deployed (role and path switches stay off). |
| **Production deployment** | Not ready and not attempted. Needs BE-01 at minimum, BE-07 for data sync, a staging environment and the §5 live smoke. |

The CRM is **not** declared production-ready on the strength of frontend tests.

---

## I. Revision 2 — decision review, P0 prioritisation, QA (2 December 2026)

Instructed changes, on top of everything above (the original findings are kept):

1. **Decision review:** `docs/product-decisions-2026-12-01.md` sets out all twelve decisions (current behaviour,
   business problem, options, recommendation, implications, frontend/backend impact, priority, approval). None is
   approved; nothing in the code assumes an answer.
2. **Backend handoff prioritised:** BE-02 and BE-03 re-rated P0 alongside BE-01; each P0 now has endpoints,
   current behaviour from source, expected secure behaviour, roles affected, an isolated-environment reproduction
   (local stack, `curl`), acceptance criteria and required regression tests, plus read-only steps for the backend
   owner to establish whether deployed client accounts have already received internal data. **Not verified on
   production or any deployed API.**
3. **Content plan status (PLAN-01) made read-only** — no unrestricted transitions. The badge and meaning stay;
   the control returns once PO-04 / PO-12 set the allowed moves.
4. **QA-01 fixed** (test defect, font swap; see §G). **QA-02 fixed:** `e2e/demo/a11y-remediation.spec.ts` › A-1
   "keyboard: month buttons, then the posts…" failed twice in the revision-2 full run (passed on retry when run
   alone). Diagnosis: the test pressed Tab while the calendar still had 0 posts rendered (logged in every run); it
   passed only when the demo posts (≈150 ms) arrived before the third Tab. Fix: wait for the first calendar post
   before tabbing; every focus assertion is unchanged. Pre-existing on `develop` (test untouched by this branch;
   a baseline comparison could not be run because the temporary checkout's linked dependencies broke Vite's cache,
   so "pre-existing" rests on the code, not a baseline run). Not a product defect.

**Gates, final state of the branch (2 December 2026)**

| Gate | Result |
|---|---|
| TypeScript, ESLint (0 warnings) | Pass |
| Unit | 914 / 914 (87 files) |
| E2E demo | 306 passed, 2 skipped (conditional), 0 failed, 0 flaky |
| Accessibility (axe) | 172 passed |
| E2E stubbed API (sync) | 49 / 49 |
| Production build + demo-free check | Pass |

**Evidence boundary:** unit tests use mocks; "demo" E2E runs against the in-browser simulated backend; "sync" E2E
runs against a stubbed API (`e2e/sync/*Stub.ts`). None of it is real API integration. Live verification (release
doc §5, V-1/V-2) and a manual screen-reader pass remain outstanding.

---

## J. Revision 3 — frontend work while backend remediation runs (2 December 2026)

**Category A — safe corrections (live):** SESS-01 same-browser session coordination; HOME-01 Client Reviewer
navigation; POST-01 rejection wording; PLAN-01/02 read-only plan status; MEM-01 held-work notice, self-removal
warning and access re-read; QA-01, QA-02 test reliability; UX-01 table overflow; UX-02 My work freshness; UX-03
campaign filters in the URL.

**Category B — waits for your decision (isolated):** `src/config/pendingPolicies.ts` holds two switches, both
**off**, each tested in both positions: `leadAssigneesMustWorkLeads` (PO-11) and `blockSelfRemoval` (PO-03).
Nothing is built for PO-02 (task Done/Cancel) or PO-04/PO-12 (plan transitions): they wait for the decision and
backend enforcement. Turning a switch on is a one-line reviewed commit naming the approval.

**Decision register:** `docs/product-decisions-2026-12-01.md` (register table, status, acceptance criteria).
**Integration readiness:** `docs/backend-integration-readiness.md` (per ticket: frontend now, expected API, change
needed, reuse, tests, dependency) and `e2e/sync/backend-readiness.spec.ts` (10 stubbed-API scenarios).

**Gates, revision 3 (2 December 2026)** — demo and accessibility suites ran through a temporary config on port 5177
because another checkout holds 5175 (config removed after the run).

| Gate | Result |
|---|---|
| TypeScript, ESLint (0 warnings) | Pass |
| Unit | 920 / 920 (88 files) |
| E2E demo | 312 passed, 2 skipped (conditional feature-switch variants), 0 failed, 0 flaky |
| Accessibility (axe) | 172 passed |
| E2E stubbed API (sync), incl. 10 readiness scenarios | 59 / 59 |
| Production build + demo-free check | Pass |

**Not tested:** anything against a real API (no staging); real client-account isolation on the server (BE-01/BE-03
need the backend owner's read-only checks); a manual screen-reader pass; Safari/Firefox; concurrent edits by two
people on the same record (last write wins, documented in `data-sync-phase1.md`).

