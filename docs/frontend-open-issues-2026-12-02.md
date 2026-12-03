# Open frontend issues after the product audit — 2 December 2026

Two low-severity issues found during the audit and deliberately **not** fixed in the audit branch, to keep it
focused. Both are frontend-only, need no backend change and no product decision, and reuse patterns the app
already has. Register entries: `docs/product-audit-2026-12-01.md` §C, UX-04 and UX-05.

## UX-04 · Admin client panel discards an unsaved rename or member selection

- **Where:** Admin › Clients › a client's panel (`src/components/admin/ClientDetailPanel.tsx`): the inline
  "Client name" form (`renameForm`) and the "Add a member" form in `MembersSection` (`form`).
- **Behaviour:** closing the panel (Close button, Escape, backdrop) with a changed name or a half-filled member
  form closes at once; the typed value is lost. Every other form in the app asks first (`useDiscardGuard`, which
  also arms the browser's leave-page warning via `useUnsavedChangesWarning`).
- **Impact:** low. Platform admins only; rare action; the loss is one typed name or one person-and-roles
  selection, re-entered in seconds. No data is written wrongly.
- **Frontend-only and safe?** Yes. No API change, no business rule.
- **Fix outline:** the panel holds two forms, while `useDiscardGuard` takes one, so report each form's
  `formState.isDirty` up to `ClientDetailPanel` (callback or a small context) and wrap `onClose` in the same
  "Discard changes?" confirm. Arm `useUnsavedChangesWarning` with the combined flag.
- **Tests:** unit test of the panel (type a new name, press Close → confirm appears; Keep editing keeps the value;
  Discard closes), plus the existing `ClientDetailPanel.test.tsx` staying green.
- **Estimate:** about 2 hours including tests.

## UX-05 · Notification filters reset after reload or Back

- **Where:** Notifications page (`src/pages/NotificationsPage.tsx`): `filters` (read status, type, search) and
  `includeMuted` are component state.
- **Behaviour:** opening a notification navigates to its record; pressing Back returns to the full, unfiltered
  list, and so does a reload. Tasks, Posts, Leads, Campaigns (UX-03) and the dashboard keep their filters in the
  URL.
- **Impact:** low to medium for people who triage many notifications: each "open, then Back" loses the
  "Unread / Tasks" view they were working through. Nothing is lost or mis-shown.
- **Frontend-only and safe?** Yes. `useUrlFilters` (`src/hooks/useDashboardFilters.ts`) already does this for
  other lists; `readStatus` and `type` are enums and should be validated on read so an edited URL falls back to
  "All".
- **Fix outline:** replace the two `useState`s with `useUrlFilters({ read: 'ALL', type: 'ALL', search: '',
  muted: '' })`; map to `NotificationFiltersValue`; the `includeMuted` query key follows the URL.
- **Tests:** one demo E2E like `campaign-filters.spec.ts` (filter Unread, open a notification, Back → still
  Unread; a filtered URL opens filtered; an unknown `type` in the URL reads as All).
- **Estimate:** about 1.5 hours including tests.

Recommended as one small follow-up branch from `develop` after the audit branch is merged.

## Investigated 3 December 2026 · validation layout shift in the Leads, Posts and Campaigns create forms

**Result: not reproduced; no code change.** UX-06 (task form: a click below an empty required field was lost
because the blur error pushed the control down mid-click) prompted a check of the other create forms with
controls inside the form body. Leads, Posts and Campaigns also show their required-field error on blur, but a
click on the attachments Link / Note switch below it registered every time: at the default and a 1440×1600
window, and even when pressed 3 px below the button's top edge. These dialogs are vertically centred, so an error
grows them roughly evenly up and down and the controls below move only a few pixels; the task form is taller and
top-anchored, so its controls moved by the error's full height.

`e2e/demo/form-layout-shift.spec.ts` keeps this from regressing (top-edge click, tall window) and pins that each
form still shows its required-field error on submit.

