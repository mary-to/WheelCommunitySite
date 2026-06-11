# Handoff: Dynamic Post Publishing for PercentWins (WheelCommunitySite)

**Date:** 2026-06-10
**Location:** /Users/cristobal/projects/WheelCommunitySite
**Branch:** N/A — this directory is **not a git repository** (`git status` returns "not a git repository")
**Plan/Spec:** None written yet — this handoff *is* the design record. No spec file exists yet under `docs/superpowers/specs/`.

## Goal

Convert the manual "generate HTML, download, upload, manually link" post-publishing workflow on the static PercentWins site into a dynamic system: `post-generator.html` publishes structured weekly setup data to a Google Sheet via a Vercel serverless API, and `setups.html` / a new `post.html` render that data live — while keeping the existing purple/gold visual theme exactly as-is.

This mirrors the architecture already built (in a feature branch/worktree) for the sibling project `SPXSpreadsStrategy`.

## Done so far

Nothing implemented yet. This entire session was discovery + brainstorming (per the `superpowers:brainstorming` skill). No files were created or modified in `WheelCommunitySite`. **The design below was presented to the user but has NOT yet been approved.**

### Discovery findings (for context, don't re-derive)

- `WheelCommunitySite` is a static site ("PercentWins" — weekly options income / wheel strategy content):
  - `index.html`, `about.html`, `how-i-trade.html`, `setups.html` — public pages.
  - `posts/2026-04-27-thursday-update.html`, `posts/2026-04-27-monday-watchlistTEST.html`, `posts/2026-04-28-monday-watchlist.html` — 3 existing static posts.
  - `posts/post-template.html` — manual template with Monday/Tuesday/Friday header variants and section structure (watchlist table, setup cards, positions table, P&L summary, closing note).
  - `post-generator.html` (1298 lines, marked "Internal tool — not public", excluded from Firebase deploy via `.firebaseignore`) — a form UI (left panel) that generates a downloadable HTML file (right panel) matching `post-template.html`. Has 3 post types (Monday/Tuesday/Friday) each with their own ticker-row/trade-row/position-row forms.
  - `styles.css` — purple/gold theme (`--purple-deep #1E0A4C`, `--purple-core #3D1A78`, `--gold #C9943A`, etc. — full variable list at top of file). **Must be preserved.**
  - No working `firebase.json` — leftover `.firebaseignore` and `firebase-debug.log` from an abandoned/different init. Site is **not currently deployed anywhere**.
  - Not a git repo.

- Sibling project `/Users/cristobal/projects/SPXSpreadsStrategy` has a `google-sheets-sync` feature in a worktree at `/Users/cristobal/projects/SPXSpreadsStrategy/.claude/worktrees/google-sheets-sync/`, which is the **reference implementation pattern** to follow:
  - `api/_lib/googleAuth.js`, `api/_lib/sheets.js`, `api/_lib/auth.js` — Google service-account auth + Sheets read/write helpers + sync-key auth check.
  - `api/journal.js`, `api/state.js` — Vercel serverless endpoints.
  - `docs/SHEETS_SETUP.md` — user-facing one-time setup doc (service account, Sheet creation, sharing, Vercel env vars). Use as a template for our setup doc.
  - `docs/superpowers/specs/2026-06-10-google-sheets-sync-design.md` and `docs/superpowers/plans/2026-06-10-google-sheets-sync.md` — the spec/plan for that feature, useful as structural references.

### Decisions made during brainstorming (via AskUserQuestion — all confirmed by user)

1. **Scope**: Dynamic post publishing (NOT a separate "track record"/stats page — that's an explicitly out-of-scope future phase).
2. **Hosting**: Site is not live anywhere yet → deploy as a **new Vercel project** (needed for serverless `/api/*` functions, same as SPX app).
3. **API security**: Yes — require a secret key (`PUBLISH_KEY`), sent as `X-Publish-Key` header, same pattern as SPX app's `SYNC_SECRET`/`X-Sync-Key`.
4. **Existing 3 static posts**: Leave as-is, untouched, still linked from `setups.html`. New posts go through the dynamic system. Feed shows both.
5. **Edit/delete**: Yes — `post-generator.html` needs a "Manage Posts" view to edit or delete previously published posts (not append-only).
6. **Sheet structure**: **Normalized multi-tab** (not a single JSON blob) — so the Sheet itself is genuinely browsable/filterable by the user.

## In progress / immediate next step

**The full design was drafted and presented to the user in chat, but the user has not yet said "approved" — they pivoted to asking about continuing in a terminal instead.**

The immediate next step for the new session is:

1. Re-present (or confirm) the design below with the user and get explicit approval.
2. Once approved, follow the rest of the `superpowers:brainstorming` flow:
   - Write the design doc to `docs/superpowers/specs/2026-06-10-dynamic-post-publishing-design.md` (create the `docs/superpowers/specs/` directory).
   - Do the spec self-review (placeholder scan, internal consistency, scope check, ambiguity check) and fix inline.
   - **Note**: this directory is not a git repo, so the skill's "commit the design doc to git" step can't run as written — ask the user whether to `git init` this project now (their global CLAUDE.md's "Student safety baseline" recommends frequent commits; flag this rather than silently skipping or silently running `git init`).
   - Ask the user to review the written spec.
   - Once approved, invoke `superpowers:writing-plans` to produce the implementation plan. Do NOT start implementation before this.

## The design (as presented, pending approval)

### Architecture
```
Browser (post-generator.html, setups.html, post.html)
        |
        v
Vercel serverless functions (/api/posts.js)
        |
        v
Google Sheet (3 tabs: Posts, Setups, ClosedTrades)
```
- Static frontend (HTML/CSS/JS, no framework) deployed as a new Vercel project.
- Google service-account credentials + `PUBLISH_KEY` live as Vercel env vars only.
- Existing 3 static posts in `/posts/` stay untouched.

### Google Sheet structure

**`Posts` tab** — one row per published post:
`id, type, date, headline, marketContext, closingNote, createdAt, updatedAt`

**`Setups` tab** — one row per ticker idea/trade across all posts (covers Monday watchlist, Tuesday new setups, "trades entered" Mon/Tue, and Friday open positions):
`id, postId, postDate, kind, ticker, optionType, strike, strike2, expiration, contracts, premium, premiumPct, ivRank, currentValue, action, isPick, note`
(`kind` = `watchlist` / `tuesday-setup` / `entered` / `open-position`)

**`ClosedTrades` tab** — one row per closed trade (Friday's P&L tracker):
`id, postId, postDate, ticker, optionType, contracts, strike, premiumCollected, closedPrice, pnl, outcome`

### API (`/api/posts.js`, Vercel)

- `GET /api/posts` → list of posts (id, type, date, headline, short excerpt) for the feed. `Cache-Control: s-maxage=60, stale-while-revalidate`.
- `GET /api/posts?id=X` → full post (Posts row + its Setups rows + its ClosedTrades rows) for rendering.
- `POST /api/posts` → create a post. Body = full structured form data. Requires `X-Publish-Key`.
- `PUT /api/posts` → update a post (replace its Setups/ClosedTrades rows, update Posts row). Requires key.
- `DELETE /api/posts?id=X` → removes the post and its related rows. Requires key.

All write endpoints validate `X-Publish-Key` against `process.env.PUBLISH_KEY`; mismatch → `401`.

### Frontend changes

1. **`post-generator.html`**:
   - "Generate Post HTML" button → "Publish Post", POSTs to `/api/posts`.
   - New "Publish Key" field, saved in `localStorage`, sent as `X-Publish-Key`.
   - New "Manage Posts" view: list published posts with **Edit** (reload into form, switch to PUT) and **Delete**.
   - Same purple/gold theme — only new buttons/state, no visual rework.

2. **`setups.html`**:
   - Feed becomes dynamic: fetches `GET /api/posts`, renders `.post-card`s with existing styling.
   - 3 existing static posts stay hardcoded in place; new posts append from the API. Filter buttons (Monday/Tuesday/Friday) keep working.

3. **New `post.html`** (e.g. `post.html?id=2026-06-15-monday-watchlist`):
   - Single template page styled like `posts/post-template.html` (purple header, watchlist table, setup cards, positions table, P&L summary).
   - Fetches `GET /api/posts?id=...`, renders sections based on `type` (monday/tuesday/friday).

### Error handling & caching
- If the API is unreachable, `setups.html` still shows the 3 static posts plus an inline "Couldn't load latest posts" notice — site never breaks.
- `GET` endpoints cached (`s-maxage=60, stale-while-revalidate`) to limit Sheets API calls.
- Failed publish/edit/delete shows a clear error in `post-generator.html` without losing form data.

### Setup steps (one-time, ~15 min — same pattern as `SPXSpreadsStrategy`'s `docs/SHEETS_SETUP.md`)
New Google Cloud service account + new Sheet with the 3 tabs above, shared with the service account; Vercel env vars: `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `SHEET_ID`, `PUBLISH_KEY`.

## Remaining work

1. Get design approval (or revisions) from user.
2. Write + self-review spec doc under `docs/superpowers/specs/`.
3. User reviews spec.
4. `superpowers:writing-plans` → implementation plan.
5. Implementation (likely: API endpoints + Sheets helper code adapted from SPX app's `api/_lib/`, `post-generator.html` changes, `setups.html` changes, new `post.html`).
6. New Vercel project setup + Google Cloud service account + Sheet creation (user-performed, ~15 min, per setup doc) + env vars.
7. Testing (per SPX app's testing approach: local behavior with no env vars unset = no-op-safe; verify publish/edit/delete round-trip; verify 401 without key).

## Conventions & decisions from this session

- **Preserve the existing purple/gold visual theme** (`styles.css` variables) — this is a hard requirement from the user, not just a default.
- **Don't touch the 3 existing static posts** in `/posts/`.
- Follow the SPX app's `google-sheets-sync` worktree as the reference pattern for Sheets auth/helpers and the env var naming convention (adapted: `PUBLISH_KEY` instead of `SYNC_SECRET`, `/api/posts.js` instead of `/api/journal.js` + `/api/state.js`).
- User's global CLAUDE.md (bypass-permissions mode) applies: no deploys, no package installs, no git operations beyond what's explicitly approved, without confirmation first.

## Open questions / requires confirmation

- **Git init**: This directory has no `.git`. The brainstorming skill normally commits the spec doc to git. Ask the user whether to `git init` here before/when writing the spec (recommended, per their global CLAUDE.md safety baseline), or skip git entirely for this project.
- **Design approval**: Not yet given — confirm before writing the spec doc.
- **Vercel project name / Google Cloud project**: Not yet decided — will come up during the setup-steps phase.

## Cleanup notes

None — no background processes, no uncommitted code changes (no code was written this session).
