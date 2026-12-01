# Backend handoff — link paths, five new roles, client file access: what Frontend needs next

**For:** Backend · **From:** Frontend · **Date:** 1 December 2026
**Backend source read:** `manaf88/CRM-PLATFORM`, branch `task-draft` at `5b962b8` and `144564a` (guide commit `71758a5`) — read-only
**Backend guides integrated:**
- *Attachment Link Paths & Video Roles* (30 November 2026, `5b962b8`)
- *New Roles & Client File Access* (30 November 2026, `144564a`)

**Frontend state:** branch `feat/attachment-paths-video-roles` (from `origin/develop` at `9f9a595`, which already carries the merged `fix/task-attachment-links` work)

The frontend is built to both guides. Where a guide and the code disagree, the frontend follows the **code**, because the code is what answers requests. Nothing below asks for a contract change. Three items need an answer or a small fix from Backend, and one deployment confirmation gates a frontend switch.

---

## Confirm first

| # | Question | What the frontend does today | If the answer differs |
|---|---|---|---|
| A | **Which backend commit is deployed on staging, and on production?** Paths need `5b962b8` or later. The five roles need migrations `1790600000000-AddVideoRoles` and `1790700000000-AddSupportMarketingDeveloperRoles` to have run. | Three per-environment switches, **all off by default**: `VITE_ATTACHMENT_LINK_PATHS` (paths, 5b962b8), `VITE_VIDEO_ROLES` (5b962b8) and `VITE_SUPPORT_MARKETING_DEV_ROLES` (144564a). While a role switch is off, its roles aren't offered in any picker, so nothing an older API would refuse gets sent (it would answer 400 on members and tasks, and 500 on invitations, see §1). A role the API already returns is always shown, labelled, kept on save and given its permissions. | Frontend turns each switch on for an environment only after you confirm its commit. No contract change is needed either way. |
| B | **Attachments by the video roles and the Software Developer on leads, campaigns and the brand profile.** The guides say: video roles add attachments to *"tasks, leads, campaigns, posts and the brand profile"* (5b962b8 §2.2); Software Developer adds them to *"tasks, leads, campaigns, brand profile"* (144564a §1.3). The code at `144564a` (`attachments.controller.ts`) allows `POST` on a lead to `ACCOUNT_MANAGER, SUPPORTER, SALES_AGENT`; on a campaign to `ACCOUNT_MANAGER, SUPPORTER, SOCIAL_MEDIA_MANAGER`; on the brand profile to `ACCOUNT_MANAGER, SUPPORTER, DESIGNER, ART_DIRECTOR, MARKETING_MANAGER, VIDEO_EDITOR, VIDEOGRAPHER`. The Software Developer is only in `INTERNAL_ROLES`, so it can add to **tasks** only. | Follows the code. Video roles add to tasks, posts and the brand profile. Software Developer adds to tasks only. Both can read lead, campaign and brand-profile attachments. | If the guides are the intent, add the roles to those `POST` routes. Then tell Frontend and we widen `ATTACH_ROLES` in `src/utils/permissions.ts` (one line per parent) once the change is deployed. |

---

## 1. Invitation body is not validated (pre-existing, still present at `144564a`)

`src/modules/invitations/invitations.controller.ts`:

```ts
@Post('companies/:companyId/invitations')
createInvitation(
  @Param('companyId', ParseUUIDPipe) companyId: string,
  // @Body() dto: CreateCompanyInvitationDto,
  @Body() dto: any,
  …
```

`CreateCompanyInvitationDto` (`@IsEmail`, `@IsEnum(CompanyMembershipRole)`, `fullName` 2–160) is commented out, so the global `ValidationPipe` has nothing to check:

- An unknown `role` doesn't get a 400. It reaches Postgres and fails on `company_invitations_role_enum` with a 500. On a database that hasn't run the two migrations, all five new roles fail the same way.
- `email` and `fullName` aren't validated server-side at all.
- With `whitelist`, unknown properties are not stripped from an `any` body.

**Ask:** restore `@Body() dto: CreateCompanyInvitationDto`. If something depended on the `any` (a field the DTO lacks), add that field to the DTO instead.

**Why the frontend can't solve it:** the frontend already sends only `{ email, role, fullName }` with a role from a fixed list. But server-side validation is the only check that holds for every client of the API.

---

## 2. Frontend status, both guides (for your test plan)

| Guide item | Frontend |
|---|---|
| Paths, rules and 2,048 limit (5b962b8 §1.2) | `src/utils/attachmentLink.ts` mirrors `is-attachment-link.ts` rule for rule. Unit tests cover every value in guide §1.4. |
| Paths stored exactly as sent (§1.3) | Edges trimmed only. No scheme added and no backslashes converted. `example.com/x` is sent as `https://example.com/x`. |
| Path flag (§1.6) | `VITE_ATTACHMENT_LINK_PATHS`, set per environment, off by default. |
| Paths shown as text with Copy path | Never rendered as a link. |
| Roles on members, invitations and task steps (both guides) | All five appear in the role checklist (agency group, used for members, employee assignment and the client panel), the invitation select and every step's task-role dropdown, in the API's enum order, once that environment's switch is on (see A). Labels and Arabic follow the guides. |
| Supporter = Account Manager (144564a §1.1) | Shares the Account Manager's permission list: create/assign tasks, members, invitations, leads, reports, automations, matrix management, posts and plans, removing others' attachments. |
| Marketing Manager = Art Director (§1.2) | Shares the Art Director's permission list: create/assign tasks, the members list (people picker), post assets and attachments, brand-profile attachments, post comments. |
| Software Developer (§1.3) | Works on tasks, uploads, adds attachments to tasks (see A-B), and sees campaigns and the matrix. Can't create or assign tasks, read the members list, comment on posts or add post attachments/assets. |
| Post comments | New frontend permission `posts:comment`, matching `POST …/comments`. Sales Agent and Software Developer see a read-only note instead of a comment box (previously the Sales Agent got a box that answered 403). |
| Client file access (§2) | A 404 from `GET …/files/:id` or `…/download-url` reads **"File not available."** It isn't retried and there's no other route. Client accounts never see task, lead, campaign or brand-profile attachment lists (agency-only routes, brand files hidden). |
| "Not changed" items in §1.1 | Untouched: the client creator is still made Account Manager, and automations still assign an Account Manager. |
| Live E2E | **Not run.** The live suite is read-only by design and needs an API on `144564a`. Demo and stubbed-API E2E cover the screens. |
