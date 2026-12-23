# AGENTS.md

Guidance for coding agents (and people) working on frontdesk (it was
"pr-desk" until it grew past pull requests). `README.md` is the
user-facing guide; this file records **how it's built and why**, so changes
keep the design intact.

## What this is

A public front desk for an open-source project: pull requests by stage and
whose turn it is, against review targets; issues and discussions by outcome
(config `issues`, `discussions`); Insights on how that changes over time; an
Overview landing page and an About page that tells contributors what to
expect. Built to stop community contributions from going stale.

- **No server.** A scheduled GitHub Actions workflow fetches GitHub state,
  writes JSON, builds a static Vite + React site and deploys it to Pages.
- **Reusable as a template copy.** Another team copies the repo, edits
  `desk.config.json`, turns on Pages, and runs the workflow. Nothing is
  specific to one project outside that config file, so a copy can pull later
  changes from upstream without conflicts. (A reusable workflow / Action was
  considered and not chosen for now.)
- **We don't measure people.** No per-person speed, load or ranking figure in
  any view, panel, digest or badge. People appear by name only to show what
  they have open; speed and load are shown for the project and its groups.
  This was a deliberate decision — don't add per-person medians back.
- This copy tracks `thunder-id/thunderid` and is published at
  `https://senthalan.github.io/frontdesk/` (repo `senthalan/frontdesk`; it
  was `pr-desk` until the rename, and the pre-rename main is kept on the
  `backup/pr-desk-main` branch).

## Commands

```bash
npm install
GITHUB_TOKEN=$(gh auth token) npm run sync   # fetch → public/data/*.json
npm run dev                                   # http://localhost:5173
npm run build && npm run preview              # production build, served locally
npm run typecheck                             # page AND sync script (two tsconfigs)
npm test                                      # vitest: unit tests + golden output over fixtures/
npm run check-config                          # validate desk.config.json, no API calls
npm run check-config -- --schema              # also regenerate desk.config.schema.json
npm run check-config -- --online              # also check labels/types/projects/categories on GitHub
```

Before pushing, run `npm run typecheck`, `npm run check-config` and
`npm test`, and check the change in a browser against real data
(`npm run sync` then `npm run build && npm run preview`). The `Check`
workflow runs the same on every pull request.

**Tests.** `tests/golden.test.ts` derives every PR, issue, discussion, Insights
figure and person from `fixtures/` (a trimmed real sync, built by
`cli/make-fixtures.ts`) and compares with `tests/__snapshots__/*.json`.
Refactors and performance work must leave those files unchanged. A real
behavior change updates them on purpose (`npm run test:update`) so the diff
is reviewed. Hand-written cases for the stage table and business days are in
`tests/derive.test.ts`; for filters, sections, row wording and the Overview's
verdict in `tests/views.test.ts`; for periods, Insights wording and discussion
follow-ups in `tests/insights.test.ts`.

## Layout

One folder per subject behind a small registry, shared code in `core/`,
the page shell in `app/`, generic UI in `ui/`, entry points in `cli/`.

```
desk.config.json             the one file a team edits
desk.config.schema.json      generated from src/core/config.ts (editor autocomplete)
examples/                    generic example config
fixtures/                    trimmed real sync, for the tests (cli/make-fixtures.ts)
tests/                       vitest: unit cases + golden snapshots
cli/
  sync.ts                    runs every subject's sync side by side, writes public/data/
  github.ts                  GraphQL client, retries on 5xx, small concurrency pool,
                             list-open-numbers and aliased fetch-by-number helpers
  check-config.ts            validation + schema generation (+ --online: check-online.ts)
  group-request.ts           group-request issue → edit desk.config.json
  make-fixtures.ts           public/data → fixtures/
src/
  core/                      shared and pure: config (zod — sync/CI only, never imported
                             at runtime by the page), constants (RESERVED_GROUP, group
                             requests; zod-free), calendar (business days, months),
                             groups, bots, stats (medians), periods (Insights'
                             periods and chart columns), insight (what a subject
                             gives Insights to draw), format (numbers in words), outcome,
                             subjects (subjectOn, zod-free), published (config.json shape)
  subjects/
    index.ts                 the registry: key, view, labels, enabled(config)
    pulls/                   derive (stage/turn/wait), queue (filters, sections, row
                             wording), insights (merged-PR figures),
                             files (published JSON shapes), sync, views/
    issues/                  derive (kind/outcome/ages), sorting (needs sorting,
                             filters, row wording), insights, files, sync, views/
    discussions/             derive (outcome per category mode, issue links),
                             followup (needs a follow-up, filters, row wording),
                             insights, files, sync, views/
  app/                       App (shell, header, view switch), Overview, About,
                             data (loading + deriving),
                             desk (shared context: data, group, repo, panel), url
                             (URL state and history), links (PanelLink, ViewLink),
                             GroupBar (header filters), InsightsView, PeopleView,
                             People + PersonDrawer, Panels, Groups (GroupField, changes
                             bar), listPeople and verdict (pure)
  ui/                        ColumnChart (Insights), Bars (Overview), FilterBar (page title, chips, search,
                             list sections and rows), Parts (pills, avatars),
                             SidePanel (+ PanelTitle, NextStep, PanelMore), ThemeToggle
.github/workflows/frontdesk.yml  schedule → check → sync → build → deploy (+ keepalive)
.github/workflows/ci.yml       pull requests: typecheck, check-config, test, build
.github/workflows/group-request.yml  group-request issue → config PR
```

- `src/**/sync.ts` run in Node only: the page tsconfig excludes them and the
  scripts tsconfig (`cli`, `src/core`, `src/subjects/**/*.ts`, `tests`)
  checks them.
- Views and drawers are `React.lazy` chunks; the landing view's code loads
  first. Don't import a view module statically from the shell, or it lands
  back in the main chunk (Vite warns `INEFFECTIVE_DYNAMIC_IMPORT`).
- **URL and history** (`app/url.ts`). Each view owns its URL keys through
  `useUrlState`; group, repo, view and the open panel are shared and live in
  `App`. Changing a filter *replaces* the history entry. Switching views
  (`desk.go`) and opening a panel (`desk.open`) *push* one, so Back undoes
  them. A pushed view URL is built from scratch, so one view's keys never leak
  into another. Never call `setQuery` for another view's keys: pass them to
  `go(view, params)`.
- **Panels are links**: `?pr=123`, `?issue=45`, `?discussion=6`, `?person=login`
  (`owner/name#n` when the desk has several repos). `history.state.panel` counts
  how deep a chain of linked panels is, and closing goes back that many entries.
  A `?pr=` that isn't open any more resolves to its merged record.
- **Rows and tabs are real `<a href>`s** (`PanelLink`, `ViewLink`): keyboard,
  new tab and copy link work. Don't put `onClick` on a `<tr>`.

## Data flow

```
every 20 min, best effort (and on push / manual run)
  restore state.json, history.json, issue-history.json, pr-board.json,
          discussion-board.json from the LIVE site (curl)
  npm run check-config (+ --online, warnings only)
  npm run sync     → config.json            parsed config                  (page loads first)
                   → pr-board.json          open PRs (unless pulls: false) (page loads second)
                   → overview.json          Overview counts, precomputed   (Overview)
                   → history.json           every merged PR                (PR tile, Insights, People)
                   → state.json             conflict tracking, fullAt      (only the next sync reads it)
                   → issue-board.json       open issues                    (Issues, Insights, People, Discussions)
                   → issue-history.json     every closed issue             (same)
                   → discussion-board.json  every tracked discussion       (Discussions, Insights, People)
                   → manifest.json          content hash per file, written last
  npm run build    → dist/ (public/ is copied in);  npm run budget
  deploy to Pages
browser
  manifest.json (no-cache, every 5 min) → each file as file?v=<hash>, refetched only when its hash changes
  config.json → which subjects, views and groups exist
  pr-board.json → derivePr() for every PR, re-derived every minute
  overview.json → the Overview (no histories or boards needed)
  history.json / issue-*.json / discussion-board.json → derive*() when a view `need`s them
```

Key decisions:

- **Stages are derived in the browser, not in the sync.** Wait times keep
  ticking between syncs (the page re-derives every minute), and config
  changes take effect as soon as the site redeploys.
- **The Overview is precomputed, the queue isn't.** `overview.json`
  (`subjects/overview.ts`, built by the sync from the same derive functions)
  holds only what doesn't change between syncs, per group and repo: PR stats
  for the last 90 days and the 90 before, on-time share for four 90-day
  periods, issues to sort by reason, opened / closed, open issues at each
  month's end, and discussions needing a follow-up. Open PR waits tick, so
  they stay derived from `pr-board.json`. A test checks the precomputed counts
  equal what the views derive.
- **Incremental fetch, daily full refetch.** Open PRs and discussions are
  re-fetched in detail only when `updatedAt` changed since the previous run
  (whose files are restored from the live site). Mergeability and CI state
  change without touching `updatedAt`, so the PR listing reads them for every
  PR each run. Everything is refetched in full every 24 h (`fullAt`) or when
  `bots` / discussion categories change. Issues are **not** incremental:
  project status and linked-PR state don't bump an issue's `updatedAt`.
- **Hashed fetches.** The page reads `manifest.json` and fetches
  `file?v=<hash>`: a file is downloaded again only when it changed, a reload
  never mixes two syncs, and the 10-minute Pages cache can't serve a stale
  mix. Files keep their plain names on disk, for the restore step.
- **Timelines stay in `pr-board.json`.** Moving them out would mean deriving
  stages in the sync; a compact encoding was measured at 37 → 32 KB gzipped,
  not worth a format change.
- **State is carried through the published site.** The workflow curls the
  previous state, histories and boards from Pages before syncing. There's
  no database, cache action or data branch. If a file is missing (first run,
  Pages down), the sync starts that part fresh — history re-backfills.
- **`public/data/` is gitignored.** Data is never committed; CI regenerates
  it. Don't add generated data to the repo.

## Sync (`cli/sync.ts`, `src/subjects/*/sync.ts`)

Token: `GITHUB_TOKEN` (CI passes `secrets.DESK_TOKEN || secrets.PR_DESK_TOKEN || github.token`;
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

Cost for thunderid (~230 open PRs, ~3,500 merged, ~900 open issues, ~320
discussions): ~100 GraphQL calls / ~25 s on a full run, ~60 on an
incremental one (most of the rest is issues), after the one-time backfills.

## Stage logic (`src/subjects/pulls/derive.ts`)

Checked in this order; first match wins:

| Stage | Condition | Turn | Waiting since | Target |
| --- | --- | --- | --- | --- |
| draft | `isDraft` | author | last activity | — |
| approved_conflict | conflicting **and** approved | `team` if `maintainerCanModify`, else author | later of approval and known conflict start | merge |
| conflict | conflicting | author | conflict start, else last activity | — |
| approved | approved | maintainer | later of approval and conflict resolution | merge |
| new | no review/comment from anyone but the author | reviewer | created / ready-for-review | firstReview |
| updated | author acted after the last reviewer action | reviewer | author's **first** action after the last review | reReview |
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
- Targets are `pulls.targets` (`targetsOf(config)`). Waiting time is in
  **business days** in `calendar.timezone`, with `calendar.weekend` (day
  names) and `calendar.holidays` (local dates) removed. SLA:
  `warn` past half the target, `breach` past it; only for stages where it's
  our turn (`onUs`).
- Badges: rebased (force-push or merge commit after the last review),
  conflict resolved (since reviewers last looked), was approved (approval
  dismissed/superseded), pushed after approval, changes requested, CI failing,
  merge status pending.

## Issues (`src/subjects/issues/`)

Off unless the config has an `issues` block (the Issues tab is hidden and an
old `?view=issues` link falls back to the landing view). Agreed with the
maintainers: **no turn, no "waiting on us", no targets for issues** — an
issue is judged by its outcome.

- **Kinds come from the config** (`issues.kinds`, in tab order). Each has a
  `key`, a `tab` (kinds may share one; they must share its mode), a `mode`
  (`fix` | `roadmap` | `plain`), match rules (`types` first, then `labels`)
  and optionally a `project` (a name in `issues.projects`). Issues that match
  no kind are `unclassified`, shown in the **last** tab as "Needs a type".
  Type wins over a conflicting label (type Task + `Type/Improvement` → task).
  Tab keys in the URL are the slugged tab names (`bugs`, `others`).
- The Issues view shows every kind in one list; the config's tabs are the
  choices in its Type filter ("No type" = matched no kind).
- **Needs sorting** (`issues/sorting.ts`) groups the open outcomes that wait
  for someone to make a call: `needs_type`, triage (`untriaged`, or on the
  board of an `untriaged` kind but still in its first column),
  `not_on_roadmap`, and `rejected` but still open. It's a grouping of
  outcomes, **not** a turn or a target. Everything else open is "planned or in
  review" (a project status, or an open linked PR) or "no plan yet".
- `issueTabs(cfg)`, `roadmapProject(cfg)` (the first roadmap kind's project:
  "time to roadmap" and history's `roadmapAddedAt` use it) and
  `projectInfo(board, name)` are the helpers; views branch on `mode`, never
  on a kind or tab name.
- **Outcome**, first match wins (`<p>` = the kind's project name):

| Mode | Outcome | Condition |
| --- | --- | --- |
| any | closed_done / closed_not_planned | closed; `stateReason` COMPLETED (or null, pre-2022) vs NOT_PLANNED / DUPLICATE. Done label: `closedLabel`, else fixed / delivered / done by mode |
| fix | fix_in_review | an OPEN PR in `closedByPullRequestsReferences` |
| fix | `<p>:<status>` | item on the kind's project |
| fix | untriaged | `untriaged: true` and not on a readable project (otherwise plain `open`) |
| roadmap | roadmap_unknown | project unreadable |
| roadmap | rejected | any configured field value in `rejectedValues` |
| roadmap | `<p>:<status>` / not_on_roadmap | on the project or not |
| plain | `<kind key>` (its `label`) | |
| — | needs_type | no kind matched |

- Ages are business days (open → now, closed → close). Median time to close
  and to roadmap are in Insights.
- **View**: a headline (how many still need sorting, and why), Type / sort /
  search, one row of filter chips, then sections: needs sorting, planned or in
  review, no plan yet. `kind`, `filter`, `sort`, `q` live in the URL; the older
  `?outcome=` is mapped (`outcomeFilter`). "Recently closed" is 90 days; older
  ones are in Insights and by link.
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
  project is published with `ok: false` (`ProjectInfo.name` = its config
  name), project fields are left out of the issue query, and the page shows
  "Roadmap unknown" / plain "Open" plus a warning. The deploy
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
- Times shown are business days, like issues, the last reply included.
- **Needs a follow-up** (`discussions/followup.ts`) groups the open outcomes
  that wait for someone: `no_replies`, `unanswered`, `no_issue`. Like "needs
  sorting", it's a grouping of outcomes, not a turn or a target. The Overview
  counts with the same rule.
- **View**: laid out like Issues. A headline, Category / sort / search, one row
  of filter chips, then two sections: needs a follow-up, and the rest.
  `category`, `filter`, `sort`, `q` in the URL; the older `?outcome=` is mapped
  (`outcomeFilter`).

## Groups

- Groups come **only** from the config: `groups[].members`, else Community.
  `community.members` overrides a group listing. First matching group wins if
  a login is in two groups.
- **No GitHub profile data is fetched or published.** An earlier version
  matched company / org memberships; it was removed because (a) the GraphQL
  `organizations` field returns *private* memberships visible to the token
  owner, which leaked onto a public page and made results depend on whose
  token ran the sync, and (b) profiles were unreliable. Don't reintroduce it.
- Changing groups re-classifies history too (Insights uses today's config).
- **Group requests.** The page can't open a PR (no server, no token), and
  GitHub can't prefill an edit to an existing file by URL, only a new issue.
  So every side panel has the same `GroupField` (`app/Groups.tsx`),
  which queues changes in a page-wide context; the changes bar (or a
  field's "request now") opens `issues/new` built by `groupRequestUrl`
  (`core/constants.ts`):
  one ``- add `login` to **Label** [key]`` body line per person, at most
  `GROUP_REQUEST_MAX` (50, for URL length); a one-person title carries the
  same, as a fallback if the body is cleared (title prefix `frontdesk: add `;
  the old `pr-desk: add ` is still accepted). `group-request.yml` runs
  `cli/group-request.ts`, which parses it with `parseGroupRequest`, edits
  the **raw** config JSON (so defaults aren't written in), moves each login
  out of any other list (key `community` = only that: no group), skips
  people already there and unknown groups, and validates. The workflow pushes `frontdesk/group-request-<issue>` and opens a
  PR with `Closes #<issue>`. Issue title and body are untrusted: they only
  reach the job through `env`, never `${{ }}` inside `run:`. Logins are
  written without `@` in titles, commits and PRs so contributors aren't
  pinged about bookkeeping. Separate requests append to the same list and
  conflict, which is why changes are batched. Needs the repo setting "Allow GitHub
  Actions to create and approve pull requests".

## Views

The header is one row: the site title, **Overview**, then one tab per enabled
subject (PRs, Issues, Discussions; from `subjects/index.ts`), **Insights**,
**People** (only with `people.enabled`) and **About**; then how old the data
is, the group and repo filters, and the theme. Each view renders its own
`GroupBar` into the header (a portal to `desk.filterSlot`), because the options
differ by view. The group filter shows **no counts**: beside a page's headline
they read as a second, different total; Overview compares the groups. `site.landing` picks the view a link without `view=`
opens (default Overview). Old links still land: `view=trends` → Insights,
`view=board` → the queue, `?reviewer=<login>` → the queue searched for that
name, `?stage=` → the matching filter.

- **Overview** (`app/Overview.tsx`): an executive summary, for someone with a
  minute. A sentence on how things are going (`app/verdict.ts`: on-time share
  against the 90 days before, 5 points or more counts as a change; opened vs
  closed issues, a tenth or more), four figures, what needs attention (each
  opens the filtered view), the same for each group, then two trends. It covers
  the **whole project and shows every group at once, so it has no group
  filter**; its links carry the group. Groups are compared, people never.
  Agreed in the redesign review; a "Where's my PR?" lookup and a "what to
  expect" box were tried in the mockup and dropped (About has the targets).
- **Queue** (the **PRs** tab): open PRs only. No merged PRs — those live in
  Insights. A headline, one row of filters (`pulls/queue.ts`: waiting on us,
  past target, approved, no reviewer yet, first review, another look, waiting
  on author, drafts), then sections: *Approved, blocked by conflicts* pinned
  first, *Past target*, *Within target*, and *Waiting on the author*, closed.
  Longest wait first. A row says what the PR needs, not its stage; the stage is
  in the panel. `filter` and `q` are in the URL. Search also matches reviewers,
  so `?q=<login>` is a bookmarkable personal queue; there's deliberately no
  "my reviews" button.
- **Insights** (`app/InsightsView.tsx`): one page for every subject (`subject=`),
  period (`period=`) and group. Each subject's `insights.ts` returns an
  `Insight` (`core/insight.ts`): headline, figures, two charts, a breakdown, the
  items behind the picked column, and a row per group. The page only draws it,
  so a new subject or figure needs no new view.
  - **Periods** (`core/periods.ts`): 14 / 30 / 60 / 90 days, 6 / 12 months, all.
    Each is compared with the same length before it, only when the data covers
    all of that and the history backfill has finished.
  - **Charts always have twelve columns**, weeks up to 60 days and months above
    (14 days would be one monthly bar), with the picked period in blue. Weeks
    are seven-day steps back from now, so 14 days is exactly two.
  - **Small numbers**: under `FEW` (5) items a column is faded, and a headline
    states the count instead of a conclusion. Short periods swing a lot; 90 days
    is the default for judging a trend.
  - *Pull requests* count in the month or week they merged. One merged with no
    response from anyone else counts as **not** on time, and the breakdown shows
    how many ("No response"). *Issues*: closed per 100 opened, backlog change by
    type, time to close (closed as done) and to roadmap. *Discussions* count
    when they were posted: share with a reply, time to the first one, ideas
    linked, questions answered.
  - There are no lines per group: the group filter and the table do that. The
    Overview's 90-day figures come from the same functions, and a test checks
    they agree.
- **People** (`people.enabled`, off by default): a lookup of what each
  person has open, not a scoreboard. Everyone from `listPeople` (open-PR
  authors, merged-PR authors, issue and discussion authors when tracked,
  config members; bots left out), one group at a time: on People the group
  filter has **no "All"** (a mixed list read as a different page and made it
  long); an "All" carried over from another view shows the default group.
  Columns are counts only: Open PRs, Merged, Open issues, Closed issues,
  Discussions, Last active. A row opens `PersonDrawer`: group, counts, open
  PRs, open issues, merged PRs, closed issues, discussions — **no medians or
  durations**. With People off there's no person panel: a name opens the
  GitHub profile.
- **About** (`app/About.tsx`): a contributor's guide, addressed to them:
  targets and how we're doing against them, whose move each row wording means
  (`NEEDS` in `pulls/queue.ts`, so it can't drift from the lists), what happens
  to an issue or discussion by type and category. Business days and groups are
  explained in the footer of every page (`App.tsx`). Generated from the config. Don't put
  project policy here that the config doesn't say.
- **Side panels**: one at a time (`panel` in `App.tsx`, rendered by
  `app/Panels.tsx`), linked: a PR's author opens the person, a person's PRs
  open the PR, an issue's linked open PR opens the PR panel, a discussion's
  linked issue opens the issue panel. All share `SidePanel` and the same
  `GroupField`. The changes bar hides while a panel is open (the field shows
  the pending change). A panel opened from a list gets Previous / Next through
  that list. Focus moves in, stays in, and returns to the row on close.
- **PR and issue panels** open with the next step (`NextStep`: what it needs,
  Open on GitHub, Copy link), then the facts, then activity; the group control
  is last, closed (`PanelMore`).
- Every filter lives in the URL (see "URL and history"), so any view can be
  bookmarked or shared. Nothing about the last visit is remembered except the
  theme: a plain link opens the landing view.
- The page warns when data is > 12 h old (the schedule has probably stopped).
  It was 3 h, but scheduled runs are often 5-7 h apart, so it was nearly always
  showing. The header always says how old the data is.

## Charts

`ui/ColumnChart.tsx` (Insights) and `ui/Bars.tsx` (Overview), plain HTML bars,
no chart library. Rules:
- One series per chart, or one pair (opened / closed, posted / replied). Colors:
  `--accent` for the picked period or latest bar, `--bar` for the rest,
  `--bar-2` for the second of a pair. Color never stands for a group.
- The value is printed on every column, so nothing depends on color or hover,
  and each column is a button with its full text as the label.
- One extreme column doesn't flatten the others: `chartMax` scales to the next
  one and the page cuts the tall one short, with its real value on top.
- Faded = too few items. Say so under the chart whenever one is showing.

## Data formats and versions

| File | Version constant | Shape |
| --- | --- | --- |
| `config.json` | `CONFIG_FILE_VERSION` (1) | `{ version, generatedAt, host, config }`: the parsed config; the page loads it first |
| `pr-board.json` | `SNAPSHOT_VERSION` (5) | `{ version, generatedAt, open: RawPr[] }` (not written with `"pulls": false`) |
| `history.json` | `HISTORY_VERSION` (1) | `{ version, generatedAt, repos: { [repo]: { syncedAt, backfillCursor, backfilled, rows } } }`; row = `[number, title, author, createdAt, mergedAt, mergedBy, firstResponseAt]`, times in Unix seconds |
| `issue-board.json` | `ISSUE_BOARD_VERSION` (2) | `{ version, generatedAt, projects: ProjectInfo[] (by config name), open: RawIssue[] }` |
| `issue-history.json` | `ISSUE_HISTORY_VERSION` (1) | like `history.json`; row = `[number, title, author, createdAt, closedAt, reason ("C"/"N"/"D"), issueType, labels, roadmapAddedAt]` |
| `discussion-board.json` | `DISCUSSION_BOARD_VERSION` (1) | `{ version, generatedAt, fullAt?, signature?, discussions: RawDiscussion[] }` (replies as `{at, author}`, `refs` as issue numbers) |
| `overview.json` | `OVERVIEW_VERSION` (2) | `{ version, generatedAt, months, periods, scopes: { [repo or ""]: { [group or "all"]: { pulls?, issues?, discussions? } } } }` (`subjects/overview-file.ts`) |
| `manifest.json` | `version: 1` | `{ version, generatedAt, files: { [name]: hash } }` (not `state.json`) |
| `state.json` | `version: 2` | `{ fullAt?, bots?, prs: { "owner/name#n": { m, conflictSince?, conflictResolvedAt? } } }` |

**Bump the version** when a file's shape changes incompatibly. The page shows
an error instead of misreading an old file, and the sync discards an old
`state.json`/`history.json` and rebuilds (a history rebuild costs a backfill).

## Config rules

- **Shape** (v2, `desk.config.json`): shared settings at the top (`site`,
  `repos`, `calendar`, `groups`, `community`, `bots`), one block per subject
  (`pulls`, `issues`, `discussions`) plus `people`. A block present = the
  subject is on; `pulls` is on unless `false`. `subjectOn(config, s)`
  (`core/subjects.ts`) is the one check.
- v1 (`pr-desk.config.json`: top-level `title`, `targets`, `businessDays`
  with Monday-first numbers, `defaultView`, `issues.roadmap/triage`, fixed
  kinds) was replaced outright, with **no migration path**, by decision: an
  old file fails `check-config` with a clear error.
- Unknown keys are ignored (zod strips them). Every field has a
  `.describe()`; it becomes the editor hover text in the generated schema.
- After changing `src/core/config.ts`, run `npm run check-config -- --schema`
  and commit the regenerated schema.
- `parseConfig` also checks duplicate group keys, `site.defaultGroup`,
  `site.landing` against enabled subjects, the timezone, and issue kinds
  (unique keys, one mode per tab, projects that exist, no project on plain
  kinds, `untriaged` only on fix kinds).
- `--online` (`cli/check-online.ts`) reports labels, issue types, project
  fields/values and categories that don't exist. Warnings only; CI runs it
  with `continue-on-error`.

## Gotchas

- **Hand-edited config JSON often has a trailing comma** or a group placed
  outside `groups`. The workflow fails at "Validate desk.config.json" and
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
- **Pages caches for ~10 minutes**; the page re-reads `manifest.json` every
  5 minutes and fetches only files whose hash changed.
- **Size budgets** (`npm run budget`, after a build): landing JS over 80 KB
  gzipped fails the build; landing data (config, manifest, PR board,
  overview) over 150 KB, or a single file over its budget, only warns.
- **Local tokens can see more than CI's.** Never add data to the published
  files that only some tokens can read (see the profile lesson above, and the
  project privacy guard under Issues).
- **Stale local data after a config change**: the page reads the config from
  `data/config.json`, written by the sync. After changing the config, re-run
  `npm run sync` before `npm run build`, or the page reads the old one (CI
  always runs both).
- **Bot logins without `[bot]`** (for example `thunder-automation-bot`) must
  be added to config `bots`, or they count as people.
- **Bot PRs are excluded everywhere**, so counts are slightly lower than
  GitHub's totals; that's expected.
- **Keep the page bundle free of zod**: import only types from
  `core/config.ts` in browser code; runtime constants go in
  `core/constants.ts`, runtime helpers in zod-free modules like
  `core/subjects.ts`.
- **The Pages URL follows the repo name.** Renaming the repo (pr-desk →
  frontdesk) moves the site; GitHub doesn't redirect Pages. The state carried
  through the live site (state.json, histories) is read from the new URL, so
  the first run after a rename starts fresh and backfills.

## Conventions

- TypeScript strict; plain React (no state library); Tailwind 3 with theme
  tokens defined as CSS variables in `src/index.css` (light and dark via
  `data-theme`).
- `derive.ts`, `queue.ts`, `sorting.ts`, `followup.ts`, `insights.ts`, `core/*`, `app/listPeople.ts` and `app/verdict.ts` stay pure (no I/O) so both the page and
  scripts can use them.
- Comments explain *why* (constraints, GitHub quirks), not what.
- Licensed Apache-2.0.
