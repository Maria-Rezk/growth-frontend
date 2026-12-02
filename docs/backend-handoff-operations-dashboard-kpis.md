# Backend handoff — operations dashboard KPI accuracy

**For:** Backend Developer · **From:** Frontend · **Date:** 1 December 2026
**Frontend state:** branch `feat/operations-dashboard-kpi-nav` (from `develop` 9f9a595)
**Backend source read:** `manaf88/CRM-PLATFORM`, branch `task-draft` (read-only). Deployed commit not established.

The nine KPI tiles on `/admin/dashboard` now open the list behind each number, carrying the dashboard
filters (see `docs/operations-dashboard-kpi-audit.md`). Six tiles reproduce their number exactly when a
client is selected. The items below are where the API does not let a list match its tile. Each is one
ticket. The frontend has shipped only what the current API supports and says so on screen; nothing in the
frontend has to change for these to land, beyond swapping the data source where noted.

No backend code, DTO, entity, migration or configuration was changed by the frontend.

---

## D-1 · "Active employees" counts client accounts

**Affected:** `GET /api/admin/dashboard/overview` → `activeEmployees` (`AdminDashboardService.getOverview`).

**Current behaviour.** `COUNT(*) FROM users WHERE status = 'ACTIVE'` (plus `id = :employeeId` when given).
There is no account-type condition, so active client contacts (portal users) are counted. The Employees
page reads `GET /api/users?type=employees`, which uses `UsersService.userTypeOf` and excludes them. With one
active client contact, the tile reads one higher than the page.

**What the frontend does now.** The tile says "includes client accounts" under the number; the Employees
page opened from it shows a warning that cannot be dismissed: "The figure counts every active user
account, client contacts included. This page lists staff only."

**Decision needed (Product Owner):** is the KPI "active staff" or "active accounts"?

**Expected contract (if "active staff", recommended).**

```jsonc
// GET /api/admin/dashboard/overview
{ "activeEmployees": 7 }   // ACTIVE users whose userTypeOf(...) === 'EMPLOYEE'
```

Same classification as `findAllEmployees('employees')`, so the count equals
`GET /users?type=employees` filtered to `status = ACTIVE`. If instead it stays "all accounts", rename the
field (`activeAccounts`) so the frontend can relabel the tile.

**Acceptance criteria.**
1. Given 3 active staff and 1 active client contact, `activeEmployees` is 3.
2. `activeEmployees` equals the number of `status = ACTIVE` rows in `GET /users?type=employees` for the same data.
3. With `employeeId` set to a client contact's id, `activeEmployees` is 0.
4. `clientId` and the date range still do not change the number.

---

## D-2 · "Published today" cannot be listed by date

**Affected:** `GET /api/admin/dashboard/overview` → `publishedToday`;
`GET /api/companies/:companyId/posts` (`FindContentPostsQueryDto`); `content_posts` entity.

**Current behaviour.** The count is `post_approval_logs` rows with `action = PUBLISHED` and `created_at` in
the range (Asia/Amman days, inclusive). `content_posts` has no publish timestamp, and the post list accepts
only `contentPlanId | status | platform | contentType`. A list of "posts published in this period" cannot
be built without one request per post for its approval log.

**What the frontend does now.** The tile opens `/posts?status=PUBLISHED` with a warning that cannot be
dismissed: the list shows every published post, whatever the date. It is not presented as exact.

**Expected contract (either option is enough).**

Option A — a column, returned everywhere posts are returned:

```jsonc
// content_posts.published_at timestamptz NULL — set when status becomes PUBLISHED, kept if re-published? (decide)
{ "id": "…", "status": "PUBLISHED", "publishedAt": "2026-11-12T06:00:00.000Z" }
```

Option B — filters on the list:

```http
GET /api/companies/:companyId/posts?status=PUBLISHED&publishedFrom=2026-11-06&publishedTo=2026-11-12
```

`publishedFrom` / `publishedTo` are `YYYY-MM-DD`, resolved with `resolveDateRange` (agency timezone, both
ends inclusive), matching the overview exactly. Add both to `FindContentPostsQueryDto` with `@IsISO8601()`.

**Also decide:** a post published, unpublished and published again — one or two in the count? Today it is
two (two log rows). The list will show it once.

**Acceptance criteria.**
1. For any range and client, the number of posts returned by the list (or with `publishedAt` in range)
   equals `publishedToday` for the same `from`, `to`, `clientId`.
2. A post published at 23:59:59.999 Amman time on the 12th is in a 12th-only range; one at 00:00:00.000 on
   the 13th is not.
3. Existing callers of `GET /posts` that pass none of the new parameters get the same response as today.
4. Whether `employeeId` applies to this KPI is decided and documented (it is ignored today — see D-4).

---

## D-3 · No agency-wide list behind the task, lead and post tiles

**Affected:** `GET /api/admin/dashboard/overview` (aggregate) versus the per-company lists
`GET /api/companies/:companyId/tasks | /leads | /posts`.

**Current behaviour.** With no `clientId`, seven tiles count across every client. Every list endpoint is
scoped to one company. Exact agency-wide lists exist only for a subset: overdue/blocked tasks inside
`/admin/dashboard/attention` (mixed with other types, capped at 200 per type) and
`/admin/dashboard/leads/overdue`.

**What the frontend does now.** With "All clients" selected, a tile opens the current client's list. The
tile's accessible name ends "for the current client only", and the list shows a warning that cannot be
dismissed: "The dashboard figure covers every client; this list shows <client> only." With a client
selected the list matches the tile exactly.

**Expected contract.**

```http
GET /api/admin/dashboard/tasks/list?bucket=dueInRange|overdue|blocked&from&to&clientId&employeeId&page&limit
GET /api/admin/dashboard/leads/list?bucket=followUpInRange|followUpOverdue&from&to&clientId&employeeId&page&limit
GET /api/admin/dashboard/posts/list?bucket=waitingClient|publishedInRange&from&to&clientId&employeeId&page&limit
```

- Guard and validation as the other dashboard routes (`PaginatedDashboardFilterDto` plus `@IsIn` on `bucket`).
- Each bucket uses exactly the condition of its overview counter (same open statuses, drafts excluded,
  same `employeeId` column, same range resolution).
- Response: the standard page envelope; each item is the entity as its company list returns it, plus
  `client: { id, name }`.

```jsonc
{ "items": [{ "id": "…", "title": "…", "dueDate": "…", "client": { "id": "…", "name": "Acme" } }],
  "pagination": { "page": 1, "limit": 20, "total": 6, "totalPages": 1 } }
```

**Acceptance criteria.**
1. For every bucket and filter combination, `pagination.total` equals the matching overview counter.
2. Without `clientId` the list spans every company; with it, only that company.
3. Rows carry `client.id` so the frontend can open the record in the right workspace.
4. `limit` above 100 is a 400, as elsewhere.

---

## D-4 · The employee filter means different things in different places

**Affected:** `getOverview`, `getApprovals` / `getWaitingApprovalRows`, `admin-attention.service.ts`,
`TasksService` list filter (`find-tasks-query.dto.ts` → `assignedToId`).

**Current behaviour.**

| Where | `employeeId` / `assignedToId` matches |
|---|---|
| Overview task counters | `tasks.assigned_to_id` only |
| `GET /companies/:id/tasks?assignedToId=` | `assigned_to_id` **or** any non-PENDING step assignee |
| Overview `waitingClientApproval` | `content_posts.created_by_id` |
| `/admin/dashboard/approvals` waiting rows, attention approval items | not applied |
| Overview `publishedToday` | not applied |

So with an employee selected, "Waiting on clients" on the KPI row and on the approvals card can disagree,
and the task list for an employee returns tasks the KPI does not count for them.

**What the frontend does now.** It narrows the task request with `assignedToId` and then keeps only tasks
whose `assignedToId` is the employee, so the list matches the KPI. The tile shows "posts they created" and
"all employees" where the employee filter means something else or nothing.

**Expected contract.** Product decides one meaning per entity and the backend applies it everywhere the
same KPI appears. Suggested: tasks → lead (`assigned_to_id`); posts → creator (`created_by_id`), also in
`getWaitingApprovalRows`; published → the actor of the PUBLISHED log row. Optionally, add
`leadOnly=true` to the task list so the API can return exactly the KPI's rows.

**Acceptance criteria.**
1. With `employeeId` set, `waitingClientApproval` in the overview equals the waiting count in `/admin/dashboard/approvals`.
2. The chosen meaning for each KPI is written in the frontend integration guide.
3. If `leadOnly` is added: `GET /tasks?assignedToId=X&leadOnly=true` returns only rows with `assigned_to_id = X`.

---

## D-5 · The timezone is not part of the contract

**Affected:** `GET /api/admin/dashboard/overview` (and every dated dashboard endpoint); `DASHBOARD_TIMEZONE`.

**Current behaviour.** Day boundaries come from `DASHBOARD_TIMEZONE` (default `Asia/Amman`). The frontend
must compute the same "today" for its presets and drill-downs; it mirrors the setting with
`VITE_AGENCY_TIMEZONE` (default `Asia/Amman`). If one side changes, "Today" silently means two days.

**Expected contract.**

```jsonc
// GET /api/admin/dashboard/overview
{
  "…": "…",
  "range": { "from": "2026-11-11T21:00:00.000Z", "to": "2026-11-12T20:59:59.999Z" },
  "timeZone": "Asia/Amman",   // new: the zone the range was resolved in
  "today": "2026-11-12"       // new: today's date in that zone, YYYY-MM-DD
}
```

**Acceptance criteria.**
1. `timeZone` equals the configured `DASHBOARD_TIMEZONE`.
2. `today` is the calendar date of the server's "now" in that zone (21:00 UTC → next day for Asia/Amman).
3. `range.from` / `range.to` are unchanged in meaning: 00:00:00.000 on `from` to 23:59:59.999 on `to`, in that zone.
4. Additive only: existing fields keep their names and values.

---

## Order of delivery (suggested)

1. D-5 (additive, small) and D-1 (one condition) — no frontend change needed beyond reading `timeZone`.
2. D-2 option B — the frontend then filters the published list by date and drops its warning.
3. D-4 decisions, then D-3 — the frontend switches "All clients" drill-downs to the new lists.

## How to verify against the frontend

`e2e/sync/dashboard-kpi.spec.ts` runs the real build against a stub that implements the current backend
rules (`e2e/sync/dashboardStub.ts`). When a ticket lands, change the stub's rule to the new contract and
the tests show which screens follow.
