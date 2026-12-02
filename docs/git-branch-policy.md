# Git branch policy and the PR #7 decision

**Recorded:** 2 December 2026 · **Decided by:** Product Owner · **Repository:** `Maria-Rezk/growth-frontend`

## Branch roles (permanent)

| Branch | Role |
|---|---|
| `develop` | Primary development and integration branch. Every feature/fix branch starts from `origin/develop` and returns to it by pull request. The deploy runbook builds from `develop` (`release-frontend-production-v1.md`). |
| `main` | Protected. Not the default branch and not a pull-request target. |
| `production` | Release reference. What is actually deployed is verified separately on the server, never assumed from a branch. |

## Decision: keep `main` as it is (Option B)

On 2 December 2026 the product-audit branch was merged twice:

| PR | Into | Merge commit | Intended |
|---|---|---|---|
| #8 | `develop` | `64e18ce` | Yes: the 10 audit commits `ea785fa`…`3b4ea28` |
| #7 | `main` | `94631fb` | No: opened against `main` because `main` is the repository default |

PR #7 brought every commit made on `develop` since `b493707` (172 commits, PRs #1, #2, #3, #5, #6) plus the 10
audit commits into `main`: 407 files changed. **Decision:** keep `main` unchanged. No revert, reset, history
rewrite or force-push. Reasons: `main` holds exactly the approved `develop` code; nothing in the repository
deploys from it; the previous baseline `b493707` is preserved on `production`; a merge revert would make Git
treat the 182 commits as already merged and silently drop them from any later `develop` → `main` merge.

## State at the decision

| Ref | Commit | Notes |
|---|---|---|
| `origin/main` | `94631fb` | File tree `fe0dea9`, identical to `develop` |
| `origin/develop` | `64e18ce` | File tree `fe0dea9`; contains all 10 audit commits; pending-policy switches off |
| `origin/production` | `b493707` | Unchanged |
| `origin/claude/solu1ions-crm-audit-2f69d4` | `3b4ea28` | Merged; can be deleted on GitHub once no longer needed |

**Consequence to remember:** `main` no longer equals production. To know what is live, read the server (or
`production` once the deployed version has been verified), not `main`.

## Still to verify (outside the repository)

The repository has no CI workflow, Dockerfile or hosting configuration, so nothing here deploys automatically.
These could still act on `main` or `production` and must be checked by someone with access:

1. GitHub repository settings: Webhooks; installed GitHub Apps and integrations (Vercel, Netlify, Cloudflare
   Pages, Render and similar); Deploy keys; Environments; organisation-level Actions.
2. The frontend server: any job that runs `git pull` or builds from a branch (cron, systemd timers, pm2, deploy
   scripts). `docs/release-server-discovery.sh` collects this read-only.
3. The deployed build itself: which commit `solu1ions.tech` serves (release doc §7, step 0).
