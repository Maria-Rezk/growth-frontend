# Frontend integration readiness — real backend (2 December 2026)

**Frontend:** `develop` `69a0225` (+ branch `fix/task-form-add-steps`, local) · **Backend:** `5a93459` (`task-draft`),
deployed to production per the Product Owner, with AddVideoRoles, AddSupportMarketingDeveloperRoles and
AuthSessions applied and the API container healthy. Backend source read only; production was not accessed for this
report (the server facts in H-3 are as reported by the Product Owner on 3 December 2026).

## 1. Staging: not available — real-API testing stopped

No isolated staging frontend or API exists: no URL in the repository or its docs (every reference is an
`example.com` placeholder), every audit records "no staging environment or test account", and DNS has no record
for `staging.`, `staging-api.`, `api-staging.`, `api.staging.`, `dev.` or `test.solu1ions.tech` (DNS lookups only;
no request was sent to any server). As instructed, nothing was run against the real API and production was not
used instead. **Everything below about the backend is from its source, not from a running system.**

## 2. What staging needs (for the Backend Developer / ops)

| # | Requirement | Why |
|---|---|---|
| S-1 | A staging API at `5a93459` (or later), **its own database**, Redis and object storage — never production's | Integration tests write records (invitations, members, tasks) |
| S-2 | All migrations through `1790900000000-AuthSessions` run | Roles and sessions under test |
| S-3 | A staging frontend origin (e.g. `staging.solu1ions.tech`) on HTTPS, in the API's CORS allow-list with credentials | Refresh cookie and CORS behave as in production |
| S-4 | Refresh-cookie settings as in production (`Secure`, `SameSite`, domain) and `TRUST_PROXY` set if behind nginx | BE-06 sessions and BE-07 rate limits are only meaningful with production-like settings |
| S-5 | Email capture (e.g. Mailpit) or the invitation token returned by the API | Invitation acceptance end to end |
| S-6 | Seed: two clients (A, B); test accounts: Agency Admin, and on client A one account per role — Account Manager, Supporter, Social Media Manager, Art Director, Marketing Manager, Designer, Video Editor, Videographer, Copywriter, Software Developer, Sales Agent, Client Owner, Client Reviewer; one Designer also on client B | Permission and isolation checks per role |
| S-7 | Test credentials delivered outside chat (environment variables for `E2E_LIVE_*`, or typed by the tester) | Credentials never pass through the assistant |
| S-8 | Confirmation of the staging API's commit | Results must name the backend version |

## 3. Staging frontend build

From a clean checkout of `develop` (after the UX-06 fix is merged, if approved):

```env
VITE_API_BASE_URL=https://<staging-api-host>/api
VITE_DEMO_MODE=false
VITE_VIDEO_ROLES=true
VITE_SUPPORT_MARKETING_DEV_ROLES=true
VITE_ATTACHMENT_LINK_PATHS=false
```

`npm ci && npm run build` (includes typecheck and the demo-free check). Verified locally on 2 December: this
configuration compiles both role flags `true` and shows all five roles in the invitation, member-role and
task-step dropdowns (production bundle served with a stubbed API). Pending-policy switches stay off.

## 4. Real-API test plan for staging (to run once S-1…S-8 exist)

Each check names the account, the action, and the expected API result. ✱ = writes data (staging only).

**Roles (5b962b8, 144564a)**

| Check | Account | Action | Expected |
|---|---|---|---|
| R-1 ✱ | Account Manager | Invite one person per new role | 201 each; invitation lists the role |
| R-2 ✱ | Invitee | Accept the invitation | Signed in; membership holds the role |
| R-3 ✱ | Agency Admin | Members → edit roles: add each new role to an existing member | 200; roles array saved, no 400 |
| R-4 ✱ | Account Manager | New task with a step per new role; save | 201; steps keep their roles |
| R-5 | Video Editor / Videographer | Post detail: add a design asset; comment | Allowed (Designer rights) |
| R-6 | Software Developer | Post detail; task detail | Can read post and comments but no comment box; can work on tasks and attach to tasks |
| R-7 | Supporter / Marketing Manager | Members, Automations, task create | Supporter = Account Manager rights; Marketing Manager = Art Director rights |
| R-8 | Read-only live suite | `E2E_LIVE_BASE_URL=… npx playwright test --project=live` | Pages load, no unexpected 4xx/5xx |

**Security fixes in `5a93459`**

| Check | Account | Action | Expected |
|---|---|---|---|
| BE-01 ✱ | AM, then Client Owner | AM writes one internal and one normal comment on a post sent to the client; Client Owner opens the post and reads `GET …/posts/:id/comments` in the network panel | Response has **no** `isInternal: true` row; a post still in internal stages answers 404 to the client |
| BE-01b | Owner + Designer on same client | Same post | Both comments (staff view) |
| BE-12 ✱ | Client Owner | Post a comment with `isInternal: true` (API tool) | Saved as not internal |
| BE-02 ✱ | Account Manager | `PATCH …/posts/:id {"status":"PUBLISHED"}` on a draft (API tool) | 400; status unchanged; no approval log |
| BE-06 | One account, two browsers | Sign in on both; idle past access-token expiry; act in both | Both stay signed in; "Log out" ends only that device |
| BE-06b ✱ | Admin changes a user's role | That user's next refresh | Signed out (all sessions end on a role change) — expected, see §5 |
| BE-14 | Account Manager | `GET …/tasks?approverId=<id>` | Tasks where that person is the approver or live-step approver |

**BE-03 — release blocker (expected to fail today)**

| Check | Account | Action | Expected today | Required before production |
|---|---|---|---|---|
| BE-03 | Client Owner | `GET …/tasks`, `…/tasks/:id/comments`, `…/leads`, `…/leads/:id/notes`, `…/responsibility-assignments/matrix`, `…/campaigns/:id` | 200 with internal data (source at `5a93459` unchanged) | 403 per the approved PO-01 scope; campaign budget removed |

## 5. API differences found (from source) and handoff items

No mismatch blocks the frontend for roles or sessions:

- **Roles:** the five values are in `CompanyMembershipRole` and `TaskAssigneeRole`; invitations accept any
  `CompanyMembershipRole` (the frontend offers a narrower list). No change.
- **Sessions (BE-06):** `POST /auth/refresh` still returns `{ user, accessToken }` and rotates the cookie;
  `POST /auth/logout` now ends only the device whose cookie it receives (the frontend sends it). No change.
  *Behaviour to expect:* a password, role or status change ends every session of that user, so somebody whose
  roles an admin edits is signed out at their next refresh. The frontend shows the sign-in page with the return
  address kept; no notice explains why. Optional frontend follow-up: none needed for release.
- **BE-14:** `?approverId=` exists now. Optional frontend follow-up: count reviews a member holds in the
  removal dialog (`MemberHoldingsNotice`).

Handoff items (Backend Developer / ops), in addition to `docs/backend-handoff-product-audit.md`:

| ID | Item | Priority |
|---|---|---|
| H-1 | Provide the staging environment S-1…S-8 | Blocks real integration testing |
| H-2 | BE-03 client read scope, after PO-01 is decided | **Production release blocker** |
| H-3 | **Configuration confirmed (3 December 2026, reported by the Product Owner):** nginx forwards `X-Forwarded-For`, and `TRUST_PROXY=1` was verified inside the running production app container (backend `5a93459`, container healthy, role migrations applied). **Still to verify:** the actual per-client-address rate-limit behaviour (two clients from different addresses get separate `X-RateLimit-Remaining` counts), on staging or by the backend owner — not by a production test from this side | Remaining part blocks deploying data sync; affects login rate limits |
| H-4 | Confirm production's refresh-cookie flags after AuthSessions | Session reliability |

## 6. Frontend fix in this round

**UX-06 — New task: a click below an empty Title was lost** (frontend-only, confirmed). Leaving the empty Title
showed "Task title is required." on blur; the message pushed the controls below it down between mouse-down and
mouse-up, so "Add steps" did nothing and a type chip stayed unticked. The task form now shows errors from the
first Create / Save press onward and updates them as fields change (`mode: 'onSubmit'`, `reValidateMode:
'onChange'`). Regression: `e2e/demo/task-form-clicks.spec.ts` (both click tests failed before the fix, pass
after; the title error still appears on Create and follows typing). Branch `fix/task-form-add-steps`, local.

Same pattern, not changed (candidates to check): other blur-validated forms with buttons inside the form body
below required fields — create forms for leads, posts and campaigns (attachment buttons).

## 7. Readiness

| Area | Status |
|---|---|
| Frontend code for the five roles | **Ready** — no code change needed; flags only |
| Frontend compatibility with `5a93459` (from source) | **Ready** — roles, sessions, BE-01/02/12/14 need no frontend change |
| Real backend integration | **Not done** — no staging (H-1) |
| BE-01, BE-02 verified on a running API | **Not done** — staging checks in §4 |
| BE-03 | **Open — blocks unrestricted client-facing production rollout** |
| Rate limits behind nginx (H-3 / BE-07) | **Configured** (`TRUST_PROXY=1`, `X-Forwarded-For` forwarded); per-client behaviour **not yet verified** |
| Production deployment | **Not ready** — needs §4 on staging, BE-03, and your approval |

## 8. Production release plan (after staging passes and BE-03 is resolved)

1. **Freeze:** pick the `develop` commit that passed staging; record it and the backend commit.
2. **Pre-checks:** backend production at the staging-tested commit, migrations applied (confirmed for
   `5a93459`); BE-03 fixed and verified on staging; per-client rate-limit behaviour verified (H-3: `TRUST_PROXY=1`
   and nginx `X-Forwarded-For` already confirmed in production).
3. **Build** from a clean checkout of that commit with the production API URL,
   `VITE_VIDEO_ROLES=true`, `VITE_SUPPORT_MARKETING_DEV_ROLES=true`, `VITE_ATTACHMENT_LINK_PATHS=false`,
   `VITE_DEMO_MODE=false`; `npm ci && npm run build` must pass the demo-free check.
4. **Deploy** per `docs/release-frontend-production-v1.md` §7, keeping the previous build's assets for old tabs.
5. **Smoke test** (read-only, one test account, quiet period — login limits may be shared): sign in; Members
   invitation dropdown shows the five roles; a task's step role dropdown shows them; a client account's post
   view shows no internal comments.
6. **Rollback:** redeploy the previous build, or rebuild with the two role flags unset; roles already granted
   stay valid.
7. **Record** the deployed frontend commit and update `production` to it only after the deployed version is
   verified on the server (branch policy).
