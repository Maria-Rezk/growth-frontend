# Backend integration readiness — product audit tickets BE-01…BE-14

**Date:** 2 December 2026 · **Branch:** `claude/solu1ions-crm-audit-2f69d4` (uncommitted)
**Tickets:** `docs/backend-handoff-product-audit.md` · **Decisions:** `docs/product-decisions-2026-12-01.md`

For each backend ticket: what the frontend does now, what the API is expected to do, what the frontend must
change when it ships, what already exists to reuse, the tests that cover it, and what the change depends on.

**Evidence boundary.** The tests named here run against mocks (unit) or a stubbed API
(`e2e/sync/backend-readiness.spec.ts`, real build, demo mode off). The stub plays the responses the handoff
*specifies*. They show the frontend copes with those responses; they do **not** show the real backend sends them.
Real compatibility is established only against a deployed API (release doc §5).

**General rule the frontend already follows.** A refusal from the API (400/403/409/422) is shown with the API's own
`message` (`errorMessage` in `src/lib/http.ts`), the record keeps its last known state, and 4xx is never retried.
So a new refusal code needs no frontend change unless the screen should *avoid offering* the action — which, for
policy-dependent actions, waits for the decision.

| Ticket | Frontend now | Expected API | Frontend change when it ships | Reuse | Tests ready | Depends on |
|---|---|---|---|---|---|---|
| **BE-01** internal comments | Client view filters `isInternal` out (`PostDetailPage.tsx`) | Client-only callers never receive internal comments | **None.** Keep the filter as defence in depth | Existing filter | `backend-readiness.spec.ts` › BE-01 ×4 (today's payload hidden; filtered payload renders) | Backend deploy only |
| **BE-02** post status via PATCH | `updatePost` strips `status` | `status` refused on PATCH (400) | **None** | `contentService.updatePost` | `backendContract.test.ts` › "PATCH /posts/:id never carries a status" | Backend deploy only |
| **BE-03** client read scope | Client portal routes exclude tasks, leads, campaigns, matrix (`AgencyRoute`) | 403 for client-only callers on those reads; campaign budget omitted (per PO-01) | **None** for option A. If PO-01 chooses to show campaigns to clients, a client campaign view is new work | `AgencyRoute`, `isClientSideOnly` | `backend-readiness.spec.ts` › BE-03 ×2 (portal pages and typed agency URLs send **no** request for tasks/leads/campaigns/matrix even when the API answers 403) | PO-01 for final scope |
| **BE-04** review bypass, cancel | Status menu offers Done on any non-step task; Cancel to every internal role | 409 `REVIEW_ACTIONS_ONLY` for Done when an approver exists; 403 Cancel for non-permitted roles | After PO-02 and the deploy: drop Done when `approverId` is set (`STATUS_OPTIONS` in `taskReview.ts`, `MyWorkPage` row actions); gate Cancel on creator/assigner/admin in `TaskDetailPage.tsx` | `taskReview.ts`, `useTaskActor`, `RoleGate` | `backend-readiness.spec.ts` › BE-04 (409 shown, status unchanged) | PO-02 + deploy |
| **BE-05** member removal guards | Held-work notice live; self-removal block built, switch off (`blockSelfRemoval`) | 409 `LAST_ACCOUNT_MANAGER`, 409 `CANNOT_REMOVE_SELF` | Turn `blockSelfRemoval` on with PO-03. Optional: show a "last Account Manager" hint before the press once the API exposes the count | `MemberHoldingsNotice`, `pendingPolicies.ts` | `backend-readiness.spec.ts` › BE-05 (409 shown, member kept, no success toast); `MembersPage.test.tsx` (both switch positions) | PO-03 + deploy |
| **BE-06** refresh token per device | Same-browser tabs queue refreshes on a Web Lock | Per-session refresh tokens or a grace window | **None**; the lock stays (it also saves requests) | `withCrossTabRefreshLock` in `http.ts` | `httpRefresh.test.ts` (5 tests incl. the two-tab race) | Backend deploy |
| **BE-07** `TRUST_PROXY` | Data-sync polling built but its deploy is blocked on this | Per-user rate-limit buckets behind nginx | **None**; unblocks deploying the data-sync phase | `syncPolicy.ts`, 429 backoff | `e2e/sync/measure.spec.ts`, `sync-behaviour.spec.ts` (shared-bucket simulation) | Server config + nginx, no code |
| **BE-08** lead assignee | Picker offers every active member (PO-11 switch off) | 400 for assignees who cannot work leads | Turn `leadAssigneesMustWorkLeads` on with PO-11 | `canWorkLeads`, `AssigneeOptions canHold` | `backend-readiness.spec.ts` › BE-08 (400 shown, owner unchanged); `AssigneeOptions.test.tsx`; `pendingPolicies.test.ts` | PO-09/PO-11 + deploy |
| **BE-09** plan lifecycle | Status read-only badge + meaning | Transition map enforced (409); drafts hidden from clients | After PO-04/PO-12: a "Move to …" control offering only allowed moves; show 409 message | `PLAN_STATUSES`, `planStatusOf`, `StatusBadge` | `workflow.test.ts` (status list), `content-plan-status.spec.ts` (read-only) | PO-04, PO-12 + deploy |
| **BE-10** automation tasks | Tasks show whatever creator the API returns | System actor (`createdById` null) | Render "Automation" when the creator is null on task detail and activity | Task people/activity rendering | To add with the change | PO-05 + deploy |
| **BE-11** Scheduled | Planned date only; no status write | `POST /posts/:id/schedule` from Approved | Add "Schedule" on approved posts (service + button + log label) | `PostWorkPanel`, `postActionsFor` | To add with the change | PO-06 + deploy |
| **BE-12** client internal comment | Client never offered "internal"; always sends `isInternal: false` | `isInternal` ignored/refused for clients | **None** | — | `backend-readiness.spec.ts` › BE-12 | Backend deploy |
| **BE-13** invitation/report notifications | Types already rendered and routed (Members, report detail) | Emitted | **None** (verify the report link for Client Owners, who cannot open report detail — route them to Reports) | `notificationMeta.tsx` | `NotificationItem.test.tsx` covers rendering | PO-07 + deploy |
| **BE-14** `approverId` filter | Removal notice counts tasks and leads only | `?approverId=` on the task list | Add a "reviews waiting on them" count to `MemberHoldingsNotice` | `MemberHoldingsNotice` | To add with the change | Backend deploy |

## Order to integrate once tickets land

1. BE-01, BE-02, BE-12 — no frontend change; run `backend-readiness.spec.ts` and then the staging checks.
2. BE-06, BE-07 — no frontend change; BE-07 unblocks the data-sync deploy decision.
3. BE-03 with PO-01 — no frontend change for option A.
4. BE-05 + PO-03 → switch `blockSelfRemoval` on. BE-08 + PO-11 → switch `leadAssigneesMustWorkLeads` on.
5. BE-04 + PO-02 → status menu and Cancel gating (small).
6. BE-09 + PO-04/PO-12 → plan "Move to …" control. BE-10, BE-11, BE-13, BE-14 → their small frontend parts.

## Staging checks (needed for real evidence)

For each P0, the reproduction in the handoff, run against staging with test accounts, plus: sign in as a Client
Owner and confirm (network panel) that no response contains `isInternal: true` or any task, lead or matrix data.
