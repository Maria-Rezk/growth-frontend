# Backend handoff — attachment links: accept Windows file paths

> **Resolved — 30 November 2026.** Shipped in backend `task-draft` `5b962b8` exactly as requested (exact-match duplicates kept). Frontend follow-up: `docs/backend-handoff-link-paths-and-video-roles.md`; the flag is now `VITE_ATTACHMENT_LINK_PATHS`, set per environment once that environment's API runs `5b962b8` or later.

**For:** Backend · **From:** Frontend · **Date:** 29 November 2026
**Backend source read:** `manaf88/CRM-PLATFORM`, branch `task-draft` (read-only)
**Frontend state:** branch `fix/task-attachment-links` (from `origin/develop` at `6e07f83`)

One ticket. The team keeps shared folders on a network drive and wants to attach their locations to tasks the same way as a Drive link. For example, `Z:\01 - New Server\Kirby\Moe\Dec R` or `\\server\shared\folder\file.pdf`. The frontend already handles these paths everywhere, but it can't send them because the API refuses them.

---

## The limitation

The attachment `url` is validated as an http(s) URL in two DTOs:

| File | Used by |
|---|---|
| `src/modules/attachments/dto/create-attachment.dto.ts` → `CreateAttachmentDto.url` | `POST /api/companies/:cid/{tasks\|posts\|campaigns\|leads}/:id/attachments` and `POST /api/companies/:cid/brand-profile/attachments` |
| `src/modules/attachments/dto/attachment-inputs.dto.ts` → `AttachmentLinkInputDto.url` | `attachmentLinks[]` on create, nested in `create-task.dto.ts`, `create-content-post.dto.ts`, `create-campaign.dto.ts`, `create-lead.dto.ts` |

```ts
@IsUrl(
  { protocols: ['http', 'https'], require_protocol: true },
  { message: 'url must be a full http(s) address' },
)
@MaxLength(2048)
url?: string;
```

The result today: `POST …/attachments` with `{ "url": "Z:\\01 - New Server\\Kirby\\Moe\\Dec R" }` returns **400** `url must be a full http(s) address`. Sending `\\server\share\file.pdf` gives the same.

Nothing else needs to change. `entity_attachments.url` is `varchar(2048)`, and `CHK_entity_attachments_payload` only requires `url IS NOT NULL` for `LINK`. The service only `trim()`s the value. Responses return `url` as stored.

### Why the frontend can't solve this alone

- Sending the path as a `file:///Z:/…` URL still fails, because `file` isn't in `protocols`. It would also change the value the user typed.
- Saving it as a `TEXT` note would succeed, but the record would then be a note and not a link. It would be stored, shown and logged as a different kind (`Text attachment added`), and duplicates wouldn't be caught.
- Any encoding trick that gets past `@IsUrl` would store something other than what the user entered. The API, not the client, has to decide what a valid link is.

---

## Requested contract

**No new endpoint, field or migration.** In both DTOs above, `url` should accept **exactly one** of these three forms:

| Form | Rule | Example |
|---|---|---|
| Web address | Unchanged: `isURL(value, { protocols: ['http','https'], require_protocol: true })` | `https://drive.google.com/…` |
| Windows drive path | `^[A-Za-z]:[\\/]`, and the rest contains none of `< > " \| ? *`, no `:`, and no control characters (U+0000–U+001F, U+007F) | `Z:\01 - New Server\Kirby\Moe\Dec R` |
| Windows network (UNC) path | `^\\\\[^\\/]+\\[^\\/]+`, where the server isn't `.` or `?` (refuse device paths `\\.\` and `\\?\`), plus the same character rules | `\\server\shared\folder\file.pdf` |

Everything else stays refused with 400, in particular `javascript:`, `data:`, `vbscript:`, `file:`, `mailto:` and `ftp:`, bare words, and forward-slash `//host/share`.

Rules that stay as they are:

- `@MaxLength(2048)` applies to all three forms.
- Leading and trailing whitespace is trimmed, as today. **Nothing else is changed:** keep inner spaces, backslashes, letter case and Unicode exactly as sent. Don't add a scheme and don't convert backslashes.
- Exactly one of `fileId` / `url` / `text`. `ATTACHMENT_PAYLOAD_INVALID` doesn't change.
- `kind` stays `LINK`. Activity metadata doesn't change: a path is never written to history, the same as URLs today.
- Keep the error message easy to read, for example: `url must be a full http(s) address or a Windows file path`.

### Suggested shape (for reference, the implementation is yours)

```ts
// e.g. src/modules/attachments/validators/is-attachment-link.ts
const DRIVE = /^[A-Za-z]:[\\/]/;
const UNC = /^\\\\([^\\/]+)\\[^\\/]+/;
const BAD = /[<>"|?*\u0000-\u001f\u007f]/;

export function isAttachmentLink(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (isURL(v, { protocols: ['http', 'https'], require_protocol: true })) return true;
  const unc = UNC.exec(v);
  if (!DRIVE.test(v) && !(unc && unc[1] !== '.' && unc[1] !== '?')) return false;
  const rest = v.slice(2);
  return !BAD.test(rest) && !rest.includes(':');
}
// Wrap as a class-validator decorator and use it in place of @IsUrl on both `url` fields.
```

### One decision for you

Duplicate detection (`repository.findOne({ where: { url } })`) uses an exact string match. Windows paths aren't case-sensitive, so `Z:\Brief` and `z:\brief` would be saved as two rows. The frontend is fine with either choice:
- **Keep the exact match.** This is the simplest option, and it matches how URLs behave today.
- **Compare paths case-insensitively** while keeping the stored value as typed.

---

## Tests we'd expect on the backend

| Input | Expected |
|---|---|
| `https://example.com/file`, `http://example.com/file` | 201 (unchanged) |
| `Z:\01 - New Server\Kirby\Moe\Dec R` | 201, `url` returned byte-for-byte the same |
| `\\server\shared\folder\file.pdf` | 201, the same |
| `Z:\عملاء\تصميم\شعار.png`, `\\serveur\partagé\été 2026\café.pdf` | 201, Unicode kept |
| The same path through `attachmentLinks` on `POST /tasks` | 201, attachment created in the same transaction |
| `javascript:alert(1)`, `data:text/html,x`, `file:///C:/x`, `ftp://x.com` | 400 |
| `Z:\bad\|name`, `Z:\what?`, `\\server`, `\\.\pipe\x`, `\\?\C:\x`, `//server/share` | 400 |
| A 2,049-character path | 400 |

---

## What the frontend already does (on `fix/task-attachment-links`)

- **Form:** web addresses with or without a scheme are accepted, and `example.com/x` is sent as `https://example.com/x`. Drive and UNC paths are recognised, kept exactly as typed, and validated with the rules above. Unsafe schemes are refused.
- **List:** web links stay clickable. A path is shown as wrapped plain text with a **Copy path** button and is never made into a link.
- **Gate:** while the API refuses paths, `ATTACHMENT_LINK_PATHS_ACCEPTED = false` (`src/types/domain.ts`), and the form tells the user that paths can't be saved yet. Nothing is sent that would fail.

**When this ships:** tell Frontend which commit is deployed. We'll flip the flag, update the tests that expect paths to be refused, and run the live E2E for create → list → copy on every format.
