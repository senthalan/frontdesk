# AGENTS.md

Guidance for coding agents (and people) working on pr-desk. `README.md` is the
user-facing guide; this file records **how it's built and why**, so changes
keep the design intact.

## What this is

A public, support-queue view of a team's open pull requests: which stage each
PR is in, whose turn it is, how long it has waited against a review target,
and what's stuck. Built to stop community contributions from going stale.
Optionally (config `issues`, `discussions`) it also tracks issues and
discussions, by outcome rather than by turn.

- **No server.** A scheduled GitHub Actions workflow fetches PR state, writes
  JSON, builds a static Vite + React site and deploys it to GitHub Pages.
- **Reusable.** Another team copies the repo (it's a template), edits
  `pr-desk.config.json`, turns on Pages, and runs the workflow. Nothing is
  specific to one project outside that config file.
- This copy tracks `thunder-id/thunderid` and is published at
  `https://senthalan.github.io/pr-desk/`.

## Commands

```bash
npm install
GITHUB_TOKEN=$(gh auth token) npm run sync   # fetch → public/data/*.json
npm run dev                                   # http://localhost:5173
npm run build && npm run preview              # production build, served locally
npm run typecheck                             # page AND sync script (two tsconfigs)
npm test                                      # vitest: unit tests + golden output over fixtures/
npm run check-config                          # validate pr-desk.config.json, no API calls
npm run check-config -- --schema              # also regenerate pr-desk.config.schema.json
```

Before pushing, run `npm run typecheck`, `npm run check-config` and
`npm test`, and check the change in a browser against real data
(`npm run sync` then `npm run build && npm run preview`). The `Check`
workflow runs the same on every pull request.

**Tests.** `tests/golden.test.ts` derives every PR, issue, discussion, trend
and person from `fixtures/` (a trimmed real sync, built by
`cli/make-fixtures.ts`) and compares with `tests/__snapshots__/*.json`.
Refactors and performance work must leave those files unchanged. A real
behavior change updates them on purpose (`npm run test:update`) so the diff
is reviewed. Hand-written cases for the stage table and business days are in
`tests/derive.test.ts`.

## Layout

One folder per subject behind a small registry, shared code in `core/`,
the page shell in `app/`, generic UI in `ui/`, entry points in `cli/`.

```
pr-desk.config.json          the one file a team edits
pr-desk.config.schema.json   generated from src/core/config.ts (editor autocomplete)
examples/                    generic example config
fixtures/                    trimmed real sync, for the tests (cli/make-fixtures.ts)
tests/                       vitest: unit cases + golden snapshots
cli/
  sync.ts                    runs every subject's sync side by side, writes public/data/
  github.ts                  GraphQL client, retries on 5xx, small concurrency pool,
                             list-open-numbers and aliased fetch-by-number helpers
  check-config.ts            validation + schema generation
  group-request.ts           group-request issue → edit pr-desk.config.json
  make-fixtures.ts           public/data → fixtures/
src/
  core/                      shared and pure: config (zod — sync/CI only, never imported
                             at runtime by the page), constants (RESERVED_GROUP, group
                             requests; zod-free), calendar (business days, months),
                             groups, bots, stats (periods, medians), outcome
  subjects/
    index.ts                 the registry: key, view, labels, enabled(config)
    pulls/                   derive (stage/turn/wait), insights (merged-PR stats),
                             files (published JSON shapes), sync, views/
    issues/                  derive (kind/outcome/ages), insights, files, sync, views/
    discussions/             derive (outcome per category mode, issue links),
                             insights, files, sync, views/
  app/                       App (shell, header, view switch), data (loading + deriving),
                             desk (shared context: data, group, repo, panel), url
                             (per-view URL state), GroupBar, TrendsView, PeopleView,
                             People + PersonDrawer, Panels, Groups (GroupField, changes
                             bar), listPeople (pure)
  ui/                        Charts, Parts (pills, chips, avatars, pager), SidePanel, ThemeToggle
.github/workflows/pr-desk.yml  schedule → sync → build → deploy (+ keepalive)
.github/workflows/ci.yml       pull requests: typecheck, check-config, test, build
.github/workflows/pr-desk-group-request.yml  group-request issue → config PR
```

- `src/**/sync.ts` run in Node only: the page tsconfig excludes them and the
  scripts tsconfig (`cli`, `src/core`, `src/subjects/**/*.ts`, `tests`)
  checks them.
- Views and drawers are `React.lazy` chunks; the landing view's code loads
  first. Don't import a view module statically from the shell, or it lands
  back in the main chunk (Vite warns `INEFFECTIVE_DYNAMIC_IMPORT`).
- Each view owns its URL keys through `useUrlState` (`app/url.ts`): written
  while the view is shown, removed when it goes away, so leaving a view
  resets its filters. Group, repo and view are shared and live in `App`.

## Data flow

```
every 20 min, best effort (and on push / manual run)
  restore state.json + history.json from the LIVE site (curl)
  npm run check-config
  npm run sync     → public/data/pr-board.json   open PRs + config      (page loads first)
                   → public/data/history.json    every merged PR        (loaded after, for Trends)
                   → public/data/state.json      conflict tracking      (only the next sync reads it)
                   → public/data/issue-board.json    open issues          (config `issues`; Issues view only)
                   → public/data/issue-history.json  every closed issue   (carried like history.json)
                   → public/data/discussion-board.json  every discussion  (config `discussions`; refetched whole)
  npm run build    → dist/ (public/ is copied in)
  deploy to Pages
browser
  fetch pr-board.json → derivePr() for every PR, in the browser
  fetch history.json  → computeTrends() / mergedInMonth()
  fetch issue-*.json  → deriveIssues()   (Issues view, Trends → Issues/Discussions, People)
  fetch discussion-board.json → deriveDiscussions()   (Discussions view, Trends → Discussions, People;
                                                       always with the issue files, to resolve Idea links)
```

Key decisions:

- **Stages are derived in the browser, not in the sync.** Wait times keep
  ticking between syncs (the page re-derives every minute), and config
  changes take effect as soon as the site redeploys.
- **State is carried through the published site.** The workflow curls the
  previous `state.json` and `history.json` from Pages before syncing. There's
  no database, cache action or data branch. If a file is missing (first run,
  Pages down), the sync starts that part fresh — history re-backfills.
- **`public/data/` is gitignored.** Data is never committed; CI regenerates
  it. Don't add generated data to the repo.

## Sync (`cli/sync.ts`, `src/subjects/*/sync.ts`)

Token: `GITHUB_TOKEN` (CI passes `secrets.PR_DESK_TOKEN || github.token`;
locally `gh auth token`). The built-in Actions token reads any public repo.

**Open PRs** — per repo:
1. List open PR numbers (`first: 100` pages; cheap).
2. Fetch detail in aliased batches of `DETAIL_BATCH` (10) PRs, `CONCURRENCY`
   (4) in flight. Cursor pagination over full detail was ~6 s per page of 25;
   this cut a sync from ~96 s to ~10 s.
3. Fields: draft, `mergeable`, `reviewDecision`, `maintainerCanModify`, CI
   rollup of the last commit, labels, requested reviewers,
   `latestOpinionatedReviews`, and `timelineItems(last: 60)` of commits,
   force-pushes, reviews, issue comments, ready-for-review and review-dismissed.
4. **Mergeability is lazy on GitHub**: the first read after a push is often
   `UNKNOWN`. Wait 3 s and re-read just those (fixed 173 of 173 in testing).

**Merged history** — two walks that both upsert rows by PR number:
- *Recent*: `UPDATED_AT DESC`, stop once a page is older than the previous
  sync minus 6 h. Usually one page. `mergedAt <= updatedAt`, so stopping on
  `updatedAt` can't skip a merge.
- *Backfill*: once, `CREATED_AT ASC`, resumable via `backfillCursor`, up to
  `BACKFILL_PAGES_PER_RUN` (120 × 50 PRs) per run. A PR merged mid-backfill can
  land before the saved cursor, but it was just updated, so the recent walk
  catches it.
- Search API is avoided: several times slower here.
- `firstResponseAt` = earliest review or comment by someone other than the
  author or a bot, from the first 10 reviews and 10 comments.

**Conflict tracking** (`applyState`) — GitHub has no event for "a conflict
started/was resolved". Each run stores every open PR's last-seen
mergeability (`m: "C" | "M"`):
- `M → C`: `conflictSince = now` (a known start).
- `C → M`: `conflictResolvedAt = now`.
- A conflict seen on the first observation has an **unknown** start
  (`conflictSince` null) — never "now", which would make an 84-day-old
  approved PR look 1 hour old.
- `UNKNOWN`: carry the previous entry unchanged.

Cost for thunderid (~210 open, ~3,300 merged): ~25 GraphQL calls / ~12 s per
sync after the one-time ~67-page backfill (~100 calls, ~3.5 min).

## Stage logic (`src/subjects/pulls/derive.ts`)

Checked in this order; first match wins:

| Stage | Condition | Turn | Waiting since | Target |
| --- | --- | --- | --- | --- |
| draft | `isDraft` | author | last activity | — |
| approved_conflict | conflicting **and** approved | `team` if `maintainerCanModify`, else author | later of approval and known conflict start | mergeDays |
| conflict | conflicting | author | conflict start, else last activity | — |
| approved | approved | maintainer | later of approval and conflict resolution | mergeDays |
| new | no review/comment from anyone but the author | reviewer | created / ready-for-review | firstReviewDays |
| updated | author acted after the last reviewer action | reviewer | author's **first** action after the last review | reReviewDays |
| on_author | otherwise | author | reviewer's first action after the author's last | — |

Definitions that matter:
- **Approved** = `reviewDecision === "APPROVED"`, or (when the repo doesn't
  require reviews and `reviewDecision` is null) at least one approval and no
  outstanding change request.
- **Author activity** = commits and force-pushes (whoever pushed — a
  maintainer's rebase also needs re-review) plus the author's own comments and
  reviews. **Reviewer activity** = reviews and comments by anyone else.
- **Bots never move the ball** and never count as reviewers, commenters or
  authors (`isBot` + config `bots`).
- `reviewers` = people who **submitted a review** (approvers first).
  `commenters` = people who only commented on the conversation. Both are
  shown; a comment alone still counts as a response for staging.
- Waiting time is in **business days** in `businessDays.timezone`, weekends
  removed (`weekendDays` is **Monday-first**: 0 = Mon … 6 = Sun). SLA:
  `warn` past half the target, `breach` past it; only for stages where it's
  our turn (`onUs`).
- Badges: rebased (force-push or merge commit after the last review),
  conflict resolved (since reviewers last looked), was approved (approval
  dismissed/superseded), pushed after approval, changes requested, CI failing,
  merge status pending.

## Issues (`src/subjects/issues/`)

Off unless the config has an `issues` block (the Issues tab is hidden and an
old `?view=issues` link falls back to the queue). Agreed with the maintainers:
**no turn, no "waiting on us", no targets for issues** — an issue is judged by
its outcome: bugs and improvements get closed, feature requests reach the
roadmap project.

- **Kind**: GitHub issue type first, then labels (`issues.kinds`), else
  `unclassified`. Kind tabs: Bugs, Improvements, Features, Others (task,
  question, unclassified). Type wins over a conflicting label (e.g. type
  Task + `Type/Improvement` → task).
- **Outcome**, first match wins:

| Kind | Outcome | Condition |
| --- | --- | --- |
| any | closed_done / closed_not_planned | closed; `stateReason` COMPLETED (or null, pre-2022) vs NOT_PLANNED / DUPLICATE |
| bug, improvement | fix_in_review | an OPEN PR in `closedByPullRequestsReferences` |
| bug, improvement | `triage:<status>` | item on the triage project |
| bug | untriaged | not on a readable triage project (improvements → plain `open`) |
| feature | roadmap_unknown | roadmap project unreadable |
| feature | rejected | any configured roadmap field value in `rejectedValues` |
| feature | `roadmap:<status>` / not_on_roadmap | on the roadmap project or not |
| task / question / unclassified | task / question / needs_type | |

- Ages are business days (open → now, closed → close). Tiles use the last
  90 days: median time to close (completed), median time to roadmap
  (opened → project item `createdAt`).
- **View hierarchy** (from the mockup review): kind tabs → group tabs →
  outcome chips → list, 25 per page, client-side. `kind`, `outcome`, `sort`,
  `page` live in the URL; kind also in localStorage.
- **Sync**: list open numbers (100/page), then aliased detail batches of 25
  (`fetchByNumber`). Closed issues: the same recent + resumable backfill walks
  as merged PRs, upserted by number; a reopened issue's row is dropped. The
  issue sync runs **concurrently** with the PR sync (two pools of 4): ~22 s
  total for thunderid (~230 PRs, ~900 open issues), ~54 s with the one-time
  closed-issue backfill.
- **Privacy guard** (the profile lesson again): `issue.projectItems` returns
  every project the token can see, *including private ones* (thunderid has
  several). `keepItems` keeps only items on a configured project, owned by the
  configured owner, with `public: true`, and only the configured fields. A
  configured private project **fails the sync**. Never publish other
  `projectItems` data.
- **Token**: the built-in Actions token can't read organization Projects v2.
  `probeProjects` reads each configured project first; if it can't, the
  project is published with `ok: false`, project fields are left out of the
  issue query, and the page shows "Roadmap unknown" plus a warning. The deploy
  still succeeds. Closed rows keep an earlier run's roadmap date in that case.
- Bot-authored issues are excluded, like bot PRs.

## Discussions (`src/subjects/discussions/`)

Same rules as issues: outcome, no turn, no targets. `discussions.categories`
maps a category name to a mode and sets the tab order; unlisted categories
are dropped at sync.

| Mode | Outcomes, first match wins |
| --- | --- |
| answer | answered (`answerChosenAt`) → closed → no_replies → unanswered |
| idea | linked → closed → no_issue |
| list | closed → no_replies → replied |

- **Replies** = comments and replies by anyone but the author and bots
  (deleted accounts count, as "ghost").
- **Idea → issue**: only references in comments and replies count, never the
  description. Checked on real data: Design/Ideas descriptions link many
  related issues, PRs and discussions as context, so counting them would mark
  almost every Idea "linked". The sync keeps only the referenced numbers
  (`#n` not inside a word, an HTML entity or a URL path, or an
  `/issues/n` link to the same repo), never comment text. The page keeps a
  number only if it is a known issue (open or closed) — `#n` may be a PR or a
  discussion. Without `issues` in the config any reference counts, unverified.
- With `issues` on, the Discussions view also loads the issue files and
  waits for them, so Ideas don't flash "No issue yet".
- **Sync**: list every discussion number (100/page), detail in aliased
  batches of 20 (`fetchByNumber(..., "discussion")`), concurrent with the PR
  and issue syncs; ~20 calls for thunderid's ~320, no change to total time.
  No history file: the whole set is refetched each run.
- Times shown are business days, like issues; "Last reply" is calendar time.
- The view shares `outcome` / `sort` / `page` / search state with Issues;
  switching views resets them. URL: `view=discussions&category=…`.

## Groups

- Groups come **only** from the config: `groups[].members`, else Community.
  `community.members` overrides a group listing. First matching group wins if
  a login is in two groups.
- **No GitHub profile data is fetched or published.** An earlier version
  matched company / org memberships; it was removed because (a) the GraphQL
  `organizations` field returns *private* memberships visible to the token
  owner, which leaked onto a public page and made results depend on whose
  token ran the sync, and (b) profiles were unreliable. Don't reintroduce it.
- Changing groups re-classifies history too (Trends uses today's config).
- **Group requests.** The page can't open a PR (no server, no token), and
  GitHub can't prefill an edit to an existing file by URL, only a new issue.
  So every side panel has the same `GroupField` (`app/Groups.tsx`),
  which queues changes in a page-wide context; the changes bar (or a
  field's "request now") opens `issues/new` built by `groupRequestUrl`
  (`core/constants.ts`):
  one ``- add `login` to **Label** [key]`` body line per person, at most
  `GROUP_REQUEST_MAX` (50, for URL length); a one-person title carries the
  same, as a fallback if the body is cleared. `pr-desk-group-request.yml` runs
  `cli/group-request.ts`, which parses it with `parseGroupRequest`, edits
  the **raw** config JSON (so defaults aren't written in), moves each login
  out of any other list (key `community` = only that: no group), skips
  people already there and unknown groups, and validates. The workflow pushes `pr-desk/group-request-<issue>` and opens a
  PR with `Closes #<issue>`. Issue title and body are untrusted: they only
  reach the job through `env`, never `${{ }}` inside `run:`. Logins are
  written without `@` in titles, commits and PRs so contributors aren't
  pinged about bookkeeping. Separate requests append to the same list and
  conflict, which is why changes are batched. Needs the repo setting "Allow GitHub
  Actions to create and approve pull requests".

## Views

- **Queue** (the **PRs** tab; it was "Open PRs" until issues and discussions
  joined): open PRs only (drafts behind a toggle). No merged PRs —
  those live in Trends. Queue sections: *Approved · conflicts* pinned first,
  then *Waiting on us*, then *Waiting on author*; sorted past-target first,
  then longest wait.
- **Trends**: subject tabs **above** the group tabs (like the issue kind and
  discussion category tabs): Pull requests / Issues / Discussions (the last
  two only when configured; `subject=` in the URL). Shared period picker
  (90 d / 6 m / 12 m / all), group tab and repo filter; on Trends the group
  tabs count what's open in the subject. Each subject: tiles, charts from
  `ui/Charts.tsx`, a per-group table (group tab "All"), a monthly data
  table, and click a month (or Enter on a bar) to list its items, each opening
  its side panel.
  - *Pull requests* (unchanged): merged per month, median first response
    (hours), first response median/p90, within target, time to merge.
  - *Issues* (`IssueTrends.tsx`, `computeIssueTrends`): kind filter; opened
    per month and closed per month on a **shared y-scale** with opened /
    closed / net in both tooltips; median time to close (bugs and
    improvements closed as done); median time to roadmap (features, by the
    month they were added); not-planned share in tiles and tables only
    (volumes are small).
  - *Discussions* (`DiscussionTrends.tsx`, `computeDiscussionTrends`):
    category filter; posted per month; median time to first reply; Q&A
    answer rate and Ideas → issues in tiles and the group table only (9 Q&A
    and 73 Ideas in total — monthly charts would be noise). Everything counts
    by the month it was posted.
  - Issue and discussion medians are business days; months run continuously
    so the opened and closed charts line up. Stats are computed from the
    derived items (`deriveIssues` / `deriveDiscussions`), not raw files.
- **People**: everyone from `listPeople` (open-PR authors, merged-PR
  authors, issue and discussion authors when tracked, config members; bots
  left out), one group at a time: on People the group tabs have **no "All"**
  (a mixed list read as a different page and made it long); an "All" carried
  over from another view, or an old `group=all` link, shows the default
  group. The group tabs count people here. Columns: Open PRs, Merged, Open
  issues, Closed issues, Discussions, Last active (latest PR, issue or
  discussion activity). The issue and discussion columns are hidden when not
  configured and show "…" until their files load. Column headers sort
  (default open PRs, most first); a queued change shows as a tag by
  the login. A row opens `PersonDrawer` (group, counts, medians, open PRs →
  PR drawer, merged PRs → merged drawer, open and closed issues → issue
  drawer, discussions → discussion drawer).
- The header switches views (PRs / Issues / Discussions / Trends /
  People; Issues and Discussions only with their config blocks); the first-response
  tile also opens Trends. There used to be a Board (kanban) view; it was
  dropped, and an old `?view=board` link opens the queue.
- **Side panels**: one at a time (`panel` in `App.tsx`), linked: a PR's author
  opens the person, a person's PRs open the PR, an issue's linked open PR
  opens the PR panel, a discussion's linked issue opens the issue panel. All share `SidePanel` and the
  same `GroupField`. The changes bar hides while a panel is open (the field
  shows the pending change).
- **Drawer** (open PR): stage, turn, wait, conflict times, group,
  approvers / reviewers / commenters / requested, last 60 timeline events.
- Filters live in the URL (`group`, `stage`, `repo`, `reviewer`, `view`; on
  Issues and Discussions also `kind` / `category`, `outcome`, `sort`, `page`;
  on Trends `subject`), so
  `?reviewer=<login>` is a bookmarkable personal queue. View, reviewer and
  issue kind are also remembered in localStorage (wrapped in try/catch).
- The page warns when data is > 3 h old (the schedule has probably stopped).

## Charts

Every Trends chart comes from `ui/Charts.tsx` (`StackedMonthChart`,
`MedianLineChart`, `ChartCard`, `Tile`), so the rules live in one place.
Direct labels at line ends are pushed apart so lines that end close together
stay readable. Follow these rules:
- Categorical colors from `--series-1..8` in `src/index.css`, light and dark
  values both validated against the page surfaces. **Color follows the
  group, never its rank**: Community is slot 1, then groups in config order.
- One y-axis per chart; never dual-axis. Bars ≤ 24 px, 4 px rounded top,
  2 px surface gap between stacked segments; 2 px lines; legend for ≥ 2
  series plus direct labels on line ends; hover tooltips; a data table.
- Two light-mode slots are under 3:1 contrast, which is why the legend,
  direct labels and table must stay.

## Data formats and versions

| File | Version constant | Shape |
| --- | --- | --- |
| `pr-board.json` | `SNAPSHOT_VERSION` (4) | `{ version, generatedAt, host, config, open: RawPr[] }` |
| `history.json` | `HISTORY_VERSION` (1) | `{ version, generatedAt, repos: { [repo]: { syncedAt, backfillCursor, backfilled, rows } } }`; row = `[number, title, author, createdAt, mergedAt, mergedBy, firstResponseAt]`, times in Unix seconds |
| `issue-board.json` | `ISSUE_BOARD_VERSION` (1) | `{ version, generatedAt, projects: ProjectInfo[], open: RawIssue[] }` |
| `issue-history.json` | `ISSUE_HISTORY_VERSION` (1) | like `history.json`; row = `[number, title, author, createdAt, closedAt, reason ("C"/"N"/"D"), issueType, labels, roadmapAddedAt]` |
| `discussion-board.json` | `DISCUSSION_BOARD_VERSION` (1) | `{ version, generatedAt, discussions: RawDiscussion[] }` (replies as `{at, author}`, `refs` as issue numbers) |
| `state.json` | `version: 2` | `{ prs: { "owner/name#n": { m, conflictSince?, conflictResolvedAt? } } }` |

**Bump the version** when a file's shape changes incompatibly. The page shows
an error instead of misreading an old file, and the sync discards an old
`state.json`/`history.json` and rebuilds (a history rebuild costs a backfill).

## Config rules

- Unknown keys are ignored (zod strips them), so removing a field never
  breaks existing configs. Removed so far: `historyDays`,
  `recentMergedDays`, `groups[].match`.
- After changing `src/core/config.ts`, run `npm run check-config -- --schema`
  and commit the regenerated schema.
- `parseConfig` also checks duplicate group keys, `defaultView`, and the
  timezone.

## Gotchas

- **Hand-edited config JSON often has a trailing comma** or a group placed
  outside `groups`. The workflow fails at "Validate pr-desk.config.json" and
  the site keeps the previous deploy. Run `npm run check-config` before
  pushing.
- **Every push to `main` redeploys** the public site (the workflow runs on
  push, except Markdown-only changes).
- **Scheduled runs are best effort.** On this repo a `*/20` cron fired only
  every 5-6 h. The cron uses `7,27,47` to stay off the top of the hour, which
  GitHub says is the busiest. Don't "fix" this with a workflow that sleeps in
  a loop and re-dispatches itself: it holds a runner all day for a few seconds
  of work. If a guaranteed interval is needed, trigger `workflow_dispatch`
  from an outside scheduler.
- GitHub disables schedules after 60 days without activity; the `keepalive`
  job pushes an empty commit after 50 quiet days.
- **Pages caches for ~10 minutes**; the page re-fetches data every 5 minutes.
- **Local tokens can see more than CI's.** Never add data to the published
  files that only some tokens can read (see the profile lesson above, and the
  project privacy guard under Issues).
- **Stale local data after a config change**: `pr-board.json` embeds the
  parsed config. After adding a config field, re-run `npm run sync` before
  `npm run build`, or the page reads the old config (CI always runs both).
- **Bot logins without `[bot]`** (for example `thunder-automation-bot`) must
  be added to config `bots`, or they count as people.
- **Bot PRs are excluded everywhere**, so counts are slightly lower than
  GitHub's totals; that's expected.
- **Keep the page bundle free of zod**: import only types from
  `core/config.ts` in browser code; runtime constants go in `core/constants.ts`.

## Conventions

- TypeScript strict; plain React (no state library); Tailwind 3 with theme
  tokens defined as CSS variables in `src/index.css` (light and dark via
  `data-theme`).
- `derive.ts`, `insights.ts`, `core/*` and `app/listPeople.ts` stay pure (no I/O) so both the page and
  scripts can use them.
- Comments explain *why* (constraints, GitHub quirks), not what.
- Licensed Apache-2.0.
