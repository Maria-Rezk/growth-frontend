# Operations dashboard — KPI navigation and filter audit

**Date:** 1 December 2026 · **Branch:** `feat/operations-dashboard-kpi-nav` (from `origin/develop` 9f9a595)
**Backend source read:** `manaf88/CRM-PLATFORM`, branch `task-draft` (read-only): `admin-dashboard.service.ts`
(`getOverview`, `getTasks`, `getWaitingApprovalRows`), `admin-attention.service.ts`, `dashboard-filter.dto.ts`,
`dashboard-time.util.ts`, `dashboard.config.ts`, `find-tasks-query.dto.ts`, `find-leads-query.dto.ts`,
`find-content-posts-query.dto.ts`, `tasks.service.ts` (list filter), `content-posts.service.ts`,
`users.service.ts`, `companies.service.ts`, `content-post.entity.ts`.

**Not established:** which backend commit is deployed. Everything below is true of `task-draft`.

---

## 1. KPI → calculation → destination

All nine tiles come from one request: `GET /api/admin/dashboard/overview?from&to&clientId&employeeId`.
"Open task" = `TODO | IN_PROGRESS | IN_REVIEW | BLOCKED`, drafts excluded. "Open lead" = anything but `WON | LOST`.
A range `[from, to]` is 00:00:00.000 on `from` to 23:59:59.999 on `to` in **Asia/Amman** (`DASHBOARD_TIMEZONE`), both ends inclusive.

| Tile | API rule | Dates | Client | Employee means | Kind | Destination | Match |
|---|---|---|---|---|---|---|---|
| Active clients | `companies.status = ACTIVE` | — | that company | — | standing | `/admin/clients?status=ACTIVE[&client=]` | exact |
| Active employees | `users.status = ACTIVE` — **every account type** | — | — | that user | standing | `/admin/employees?status=ACTIVE[&employee=]` | approximate (D-1) |
| Due today | open task, `dueDate` in range | ✓ | ✓ | task `assignedToId` | period | `/tasks?due=period&dueFrom&dueTo[&lead]` | exact* |
| Overdue | open task, `dueDate < now` | — | ✓ | task `assignedToId` | as of now | `/tasks?due=overdue[&lead]` | exact* |
| Blocked tasks | `status = BLOCKED`, not draft | — | ✓ | task `assignedToId` | as of now | `/tasks?status=BLOCKED[&lead]` | exact* |
| Waiting on clients | post `status = READY_FOR_CLIENT` | — | ✓ | post `createdById` | as of now | `/posts?status=READY_FOR_CLIENT[&createdBy]` | exact* |
| Follow-ups today | open lead, `nextFollowUpAt` in range | ✓ | ✓ | lead `assignedToId` | period | `/leads?due=period&dueFrom&dueTo[&assignee]` | exact* |
| Overdue follow-ups | open lead, `nextFollowUpAt < now` | — | ✓ | lead `assignedToId` | as of now | `/leads?due=overdue[&assignee]` | exact* |
| Published today | approval-log `PUBLISHED` events in range | ✓ | ✓ | **not applied** | period | `/posts?status=PUBLISHED` | approximate (D-2) |

\* Exact when the dashboard has a client selected. Tasks, Leads and Posts are one-client workspaces; with
"All clients" the link opens the current workspace and the page says the figure covers every client (D-3).

Every client-scoped link also carries `client=<id>` (switches the workspace, then is dropped from the URL),
`kpi=<key>` (drives the "From the operations dashboard" notice) and `kpiScope=all-clients` when no client was
selected. These are frontend route parameters only. Parameter names live in `src/utils/kpiLinks.ts`.

Each tile shows its basis under the number ("Current, all dates", "As of now, all dates", or the range), and
names a selected filter it ignores ("all employees", "all clients", "posts they created").

## 2. Filter audit

| # | Check | Before | Now |
|---|---|---|---|
| 1 | Each filter changes the intended KPIs | ✓ (API applies them) | unchanged; E2E checks 8 combinations × 9 tiles against known fixture counts |
| 2 | Filters combine | ✓ | E2E: client + employee, client + range |
| 3 | Timezone / boundaries | **✗** "Today" and presets used the viewer's timezone; the API uses Asia/Amman | all dates computed in the agency zone (`src/utils/agencyTime.ts`, `VITE_AGENCY_TIMEZONE`, default Asia/Amman); inclusive boundaries mirrored in drill-downs |
| 4 | "Today" timezone | **✗** viewer's zone; a dashboard open past midnight kept yesterday | agency zone; re-renders at the agency's midnight |
| 5 | Unambiguous date format | **✗** native date input shows 11/12 or 12/11 by locale | range restated in words ("6 Nov 2026 – 12 Nov 2026") with the timezone named |
| 6 | Start after end | **✗** only `min`/`max` attributes; a typed value went to the API, which returned an empty window → every dated KPI read 0 | inline error on the edited field, `aria-invalid`, nothing sent; a reversed range in a link is refused with a note |
| 7 | Presets set both dates | ✓ | unchanged; counted in agency days |
| 8 | Active preset shown | ✓ (`aria-pressed`) | plus "(last 7 days)" / "(custom range)" in the range note |
| 9 | Manual date clears preset | ✓ (derived) | unchanged; a manual range equal to a preset lights it |
| 10 | Reset | ✓ removes the four params | documented default: today (agency zone), all clients, all employees |
| 11 | Correct IDs | ✓ `company.id`, `user.id` | non-UUID ids in a link are refused (the API 400s every widget on them) |
| 12 | Zero states | ✓ numbers; **✗** an unknown or still-loading id showed "All clients" in the select | the select shows "Loading client…" / "Unknown client"; zero tiles stay links; destination shows "No … match these filters" |
| 13 | Stale responses | ✓ (React Query key per filter set) | E2E proves a late answer for an older filter never replaces the current one |
| 14 | Loading / error | **✗** nine tiles collapsed to three skeleton lines (layout jump); error/null removed the tiles | the grid is always drawn; "—" while loading or on error (never 0), `aria-busy`, error with Retry, tiles stay navigable |

## 3. Bugs fixed

1. Dashboard "today" and presets in the viewer's timezone instead of the agency's (wrong day for anyone outside UTC+3, and for everyone between 21:00 and 24:00 UTC).
2. Start-after-end ranges sent to the API, producing a row of false zeros.
3. Invalid `clientId` / `employeeId` in a URL sent to every widget (400 on all of them).
4. Client/employee select mislabelled "All …" while its list loaded, or for an id not in the list.
5. KPI row layout jump on every filter change; tiles disappeared on error.
6. Three tiles had no action, three scrolled the page, one opened a modal — none carried the filters.
7. Leads page (pre-existing): the follow-up filter (`due=`) filtered only the current server page of 25/100, so matches on later pages were hidden and the pager counted removed leads.
8. Labels "Due today", "Follow-ups today", "Published today" stayed while a multi-day range was selected; they now read "… in period" when the range is not today. The calculation is unchanged.

## 4. Discrepancies for the Backend Developer (no frontend workaround shipped)

Actionable tickets — current behaviour, expected contract, endpoints, acceptance criteria — are in
`docs/backend-handoff-operations-dashboard-kpis.md`. Summary:

### D-1 · "Active employees" counts client contacts
`getOverview` counts `users.status = ACTIVE` with no account-type condition, so client portal users are
included. The Employees page lists `GET /users?type=employees`. **Ask:** decide the definition; if it is
staff, restrict the count with the same `userTypeOf` rule `findAllEmployees('employees')` uses. Until then the
Employees page shows a notice explaining the difference. *Business definition — not changed by frontend.*

### D-2 · "Published today" cannot be listed by date
The count reads approval-log `PUBLISHED` events; `content_posts` has no `publishedAt`, and
`GET /companies/:id/posts` accepts only `contentPlanId | status | platform | contentType`. **Ask (either):**
(a) a `publishedAt` column set on publish and returned by the post list, or (b) `publishedFrom` / `publishedTo`
on `FindContentPostsQueryDto` with the same agency-day boundaries. Also confirm whether a post published twice
(re-publish) should count twice, as log events do today. The frontend currently links to all published posts
with a notice.

### D-3 · No agency-wide list behind the task, lead and post tiles
With "All clients" the tiles count every client, but every list endpoint is per company. The exact
agency-wide lists exist only for overdue/blocked tasks (`/admin/dashboard/attention`, mixed types, capped at
200 per type) and overdue follow-ups (`/admin/dashboard/leads/overdue`). **Ask:** one paginated
`GET /admin/dashboard/tasks/list` and `/leads/list` and `/posts/list` taking the dashboard filter plus a
`bucket` (`dueInRange | overdue | blocked`, `followUpInRange | followUpOverdue`, `waitingClient | publishedInRange`),
returning rows with `client { id, name }`. The frontend would then open an agency-wide list instead of one
workspace.

### D-4 · Inconsistent employee semantics between widgets (information)
- "Waiting on clients" applies the employee filter to `createdById`; the approvals widget and the attention
  feed's approval items ignore it. Same figure, two answers when an employee is selected.
- The task list's `assignedToId` filter also matches step assignees (`task_assignees`, status ≠ PENDING); the
  KPI counts only `t.assignedToId`. The frontend narrows with the API filter, then matches the lead exactly.
- "Published today" ignores the employee filter (no actor condition). Intended?

### D-5 · Timezone source
`DASHBOARD_TIMEZONE` is server config; the frontend mirrors it with `VITE_AGENCY_TIMEZONE` (default
Asia/Amman). **Ask:** return the zone in the overview response (it already returns `range`), so the two can
never drift.

## 5. Tests

- Unit: `agencyTime.test.ts`, `useDashboardFilters.test.ts`, `kpiLinks.test.ts` (9 tiles × 5 filter combinations), `kpiDrillDown.test.ts`, `KpiRow.test.tsx`, `AdminFilterBar.test.tsx`, `RequireCompany.test.tsx` (client switch).
- On screen: where a list cannot match its tile (D-1, D-2, or D-3 with "All clients"), the list shows a
  warning-toned notice that cannot be dismissed, the tile's accessible name says "for the current client
  only" where it applies, and the Active employees tile says "includes client accounts". A filter in a link
  that a page cannot apply (an invalid due range, an unknown value) is reported with a "Remove from link"
  action rather than dropped.
- E2E (real build, stubbed API with known counts): `e2e/sync/dashboard-kpi.spec.ts`, fixture `e2e/sync/dashboardStub.ts`.
  Run: `CI=1 npx playwright test -c playwright.sync.config.ts e2e/sync/dashboard-kpi.spec.ts`.
