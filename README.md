# PR desk

A public, support-queue view of your team's open pull requests: whose turn
each PR is, how long it has waited, and what's stuck. Built for projects that
get outside contributions and need to stop them from going stale.

It runs entirely on GitHub: a scheduled workflow fetches PR state every 20
minutes and publishes a static page to GitHub Pages. No server, no database,
no secrets for public repos.

## What it shows

Every open PR is placed in one stage, by whose move it is:

| Stage | Meaning | Whose turn |
| --- | --- | --- |
| **New** | No review or comment from anyone but the author | Reviewer |
| **On author** | A reviewer acted after the author's last update | Author |
| **Updated** | The author pushed or replied after the last review | Reviewer |
| **Approved** | Approved and mergeable | Maintainer |
| **Approved · conflicts** | Approved, but conflicts with the base branch | Us, if the author allows maintainer edits; otherwise the author |
| **Conflicts** | Conflicts and not approved | Author |

Conflicts are checked first, so a conflicting PR never shows as Approved or
On author. Approved PRs with conflicts are pinned to the top of the queue,
since they're the cheapest work to finish.

On top of that:

- **Groups.** Authors are split into the groups you list (for example "Core
  team", "Partner Co") and **Community** for everyone else. Community opens
  first.
- **Waiting time** counts business days in your timezone, and turns amber at
  half the target and red past it.
- **Badges:** rebased, conflict resolved, was approved, pushed after approval,
  changes requested, CI failing.
- **PRs**: the queue of open PRs, a reviewer filter ("my queue"), and a detail
  drawer with each PR's recent activity. Filters are kept in the URL, so
  `?reviewer=your-login` is a bookmarkable personal queue.
- **Trends** over your whole history, for the last 90 days, 6 months, 12
  months or all time, by group. **Pull requests**: merged per month, median
  time to first response per month, and per-group figures (first response
  median and p90, share answered within target, time to merge). With issues
  and discussions tracked, two more subjects: **Issues** (opened vs closed
  per month, median time to close bugs and improvements, median time for a
  feature request to reach the roadmap, share closed as not planned) and
  **Discussions** (posted per month, median time to first reply, Q&A answer
  rate, share of Ideas linked to an issue). Click a month in a chart to list
  what happened in it; click an item for its side panel.
- **Issues** (optional, see [Issues](#issues)): open and closed issues by
  kind (bugs, improvements, features, others) and group, judged by where they
  ended up — bugs closed, feature requests on your roadmap project.
- **Discussions** (optional, see [Discussions](#discussions)): discussions by
  category and group — Q&A answered or not, Ideas turned into issues or not,
  other categories replied to or not.
- **People**: everyone who has opened a PR, issue or discussion or is listed
  in the config, one group at a time, with open and merged PR counts and
  (when tracked) open issues, closed issues and discussions. A person's side panel lists their PRs, issues
  and discussions and lets you change their group (see
  [Groups from the page](#groups-from-the-page)).

### What each view covers

| View | Shows |
| --- | --- |
| **PRs** | Every open PR (drafts behind a toggle). No merged PRs. |
| **Issues** | Every open issue, and every closed one behind the Closed chips. Only with an `issues` block in the config. |
| **Discussions** | Every discussion in the configured categories, open and closed. Only with a `discussions` block. |
| **Trends** | Every merged PR since the repo's first one, by month and group; with issues and discussions tracked, every issue and discussion too. |
| **People** | Everyone with a PR, issue, discussion or config entry, by group. |

Bot PRs (Dependabot, Copilot, your `bots` list, …) are left out everywhere,
so counts are a little lower than GitHub's.

## Set it up for your project

1. **Create your copy.** Click **Use this template** (or fork / copy this
   repository). It can live under your user or your organization, and doesn't
   have to be in the same org as the repos it tracks.
2. **Edit `pr-desk.config.json`.** At minimum set `title` and `repos`; then add
   your groups. See [Configuration](#configuration) and
   [`examples/pr-desk.config.example.json`](examples/pr-desk.config.example.json).
3. **Turn on Pages.** Settings → Pages → Source: **GitHub Actions**.
4. **Run it.** Actions → **Sync and publish** → **Run workflow**, or just push
   a commit. After that it runs on a 20-minute schedule on its own.
5. **Optional: group requests.** Settings → Actions → General → Workflow
   permissions → tick **Allow GitHub Actions to create and approve pull
   requests**, so group changes made on the page can open config PRs
   (see below).

Your desk is then at `https://<owner>.github.io/<repo>/`.

## Configuration

`pr-desk.config.json` (editors autocomplete it from
`pr-desk.config.schema.json`):

```json
{
  "$schema": "./pr-desk.config.schema.json",
  "title": "Acme PR desk",
  "description": "Open pull requests to Acme projects, by whose turn it is.",
  "repos": ["acme/widget", "acme/widget-docs"],
  "groups": [
    { "key": "core", "label": "Core team", "members": ["alice", "bob"] },
    { "key": "partner", "label": "Partner Co", "members": ["carol"] }
  ],
  "community": { "label": "Community", "members": [] },
  "defaultView": "community",
  "targets": { "firstReviewDays": 2, "reReviewDays": 2, "mergeDays": 1 },
  "businessDays": { "timezone": "Europe/Berlin", "weekendDays": [5, 6] },
  "bots": ["acme-release-bot"]
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `title`, `description` | `"PR desk"` | Page heading. |
| `repos` | required | `owner/name` of each repository to track. |
| `groups[]` | `[]` | Your groups. `key` is lowercase and can't be `community`. |
| `groups[].members` | `[]` | GitHub logins in this group. |
| `community.label` | `"Community"` | Name of the everyone-else group. |
| `community.members` | `[]` | Optional: authors listed here count as Community even if a group also lists them. |
| `defaultView` | `"community"` | Tab opened first: a group key, `community` or `all`. |
| `targets` | `2 / 2 / 1` | Business days allowed for a first review, a re-review after an update, and merging an approved PR. |
| `businessDays.timezone` | `"UTC"` | IANA timezone that defines your working days. |
| `businessDays.weekendDays` | `[5, 6]` | Days off, **Monday-first**: `0` = Mon … `6` = Sun. |
| `bots` | `[]` | Extra logins to ignore, on top of the built-in list (Dependabot, Renovate, Copilot, CodeRabbit, …). |
| `issues` | off | Track issues too; see [Issues](#issues). |
| `discussions` | off | Track discussions too; see [Discussions](#discussions). |

An author's group comes only from these lists: listed in a group's `members`
→ that group; otherwise → Community. Nothing is inferred from GitHub
profiles.

### Groups from the page

Every side panel (open PR, merged PR in Trends, person in People) has the same
**Group** line: the current group and **Move to [group] · Add to changes**.
Changes from anywhere collect in a bar at the bottom of the page, and
**Request on GitHub** sends them as one prefilled issue, with one
``- add `login` to **Group** [key]`` line per person (up to 50; `community`
means "in no group"). **or request now** sends just that one person. When the
issue is submitted, the **Group request** workflow edits
`pr-desk.config.json`, opens one pull request that closes the issue, and
comments the link; a maintainer still reviews and merges it. People already in
that group, or unknown groups, are noted and skipped. Batch changes into one
request rather than sending many: separate PRs that all edit the same list
conflict with each other. This needs Issues enabled and the Actions setting in
step 5.

Run `npm run check-config` to validate the file without calling GitHub; the
workflow runs the same check before every sync.

### Issues

Add an `issues` block to get an **Issues** view. There's no "whose turn" for
issues: each one is judged by its outcome.

```jsonc
"issues": {
  "roadmap": { "project": 6, "fields": ["Define Status", "Track"], "rejectedValues": ["Rejected"] },
  "triage": { "project": 4 }
}
```

The view goes **kind → group → outcome**: tabs for Bugs, Improvements,
Features and Others; then the group tabs; then outcome chips with counts and
a list, 25 per page (page, kind, outcome and sort are kept in the URL).

| Kind | Outcomes |
| --- | --- |
| Bugs, improvements | status on the `triage` project (bugs not on it are flagged), **Fix in review** when a linked PR is open, then **Closed · fixed** or **Closed · not planned** |
| Features | **Not on roadmap**, or **Roadmap · *status*** on the `roadmap` project, **Rejected** (a field value in `rejectedValues`), then closed |
| Others | **Task**, **Question**, or **Needs a type** (no issue type or kind label) |

| Field | Default | Meaning |
| --- | --- | --- |
| `issues.kinds.<kind>` | see below | `types` (GitHub issue types) and `labels` that make an issue a `bug`, `improvement`, `feature`, `task` or `question`. The issue type wins; labels are the fallback. Defaults: Bug / `Type/Bug`, `bug`; `Type/Improvement`, `enhancement`; Feature / `Type/New Feature`; Task / `Type/Task`; `Type/Question`, `question`. |
| `issues.roadmap` | none | `{ project, owner?, statusField, fields, rejectedValues }`: the organization project (v2) whose items count as "on the roadmap". `fields` are extra single-select fields shown in the issue panel. |
| `issues.triage` | none | Same shape: the project that holds bug triage status. |
| `issues.reasonLabels` | `["Resolution/"]` | Label prefixes shown as the reason an issue was closed. |
| `issues.highlightLabels` | `Severity/`, `Priority/`, `good first issue` | Labels shown next to titles (a trailing `/` makes it a prefix). |

Projects must be **public**: the sync stops with an error on a private one,
and only the configured projects and fields are ever written to the page
(a token can see private projects that the public can't). Reading organization
projects needs a token with Projects read access: the built-in Actions token
can't, so add a `PR_DESK_TOKEN` (fine-grained, organization **Projects: read**,
plus read access to the repos). Without it the view still works and shows
roadmap and triage status as unknown.

### Discussions

Add a `discussions` block to get a **Discussions** view. It has the same
shape as Issues: **category → group → outcome**, 25 per page. Each category
you list is judged one of three ways; categories you leave out aren't shown.

```jsonc
"discussions": {
  "categories": { "Q&A": "answer", "Ideas": "idea", "General": "list", "Design": "list" }
}
```

| Mode | Outcomes |
| --- | --- |
| `answer` | **Answered** (time to the accepted answer), **Replied, not answered**, **No replies**, **Closed** |
| `idea` | **Linked to an issue** (shows that issue's outcome), **No issue yet**, **Closed** |
| `list` | **Replied**, **No replies**, **Closed** |

"Replies" means comments and replies from anyone but the author and bots. An
Idea counts as linked when a **comment or reply** links an issue (`#123` or
an issue URL in this repo). Links in the description don't count, because
they're usually related work rather than a follow-up issue. With `issues` on,
only references to real issues count (not PRs or other discussions), and the
issue's outcome is shown. The default is `{ "Q&A": "answer", "Ideas": "idea",
"General": "list" }`.

## Private repositories

The workflow's built-in token can read any public repository. To track
private ones, add a repository secret `PR_DESK_TOKEN` holding a fine-grained
personal access token with read access to those repos' pull requests. Note
that publishing Pages from a private repository needs a paid GitHub plan, and
the page is public unless your plan supports private Pages.

## How it works

```
schedule (every 20 min, best effort)
  └─ npm run sync      scripts/sync.ts → public/data/pr-board.json, history.json, state.json
                       (+ issue-board.json, issue-history.json with an `issues` block,
                          discussion-board.json with a `discussions` block)
  └─ npm run build     Vite → dist/
  └─ deploy            GitHub Pages
browser
  └─ loads data/pr-board.json and works out stages and wait times locally,
     so wait times stay current between syncs
```

- **API cost:** about 1 + open/10 GraphQL calls per repo for open PRs, plus
  usually one more for new merges. Around 25 calls for a repo with 200 open
  PRs, well within the built-in token's hourly limit at a 20-minute schedule.
- **Merged history:** the first run backfills every merged PR (merged/50
  calls, resumed over several runs for very large repos); later runs only add
  new merges. It's published as `data/history.json` (number, title, author,
  times, merger, first-response time) and loaded only by the Trends view.
- **Issues:** about open/100 + open/25 calls per repo (~50 for 1,000 open
  issues), run alongside the PR sync, plus a one-time backfill of closed
  issues (closed/50 calls). Both issue files are loaded only when the Issues
  view opens.
- **Discussions:** every discussion is refetched each run (~n/100 + n/20
  calls; ~20 for 300 discussions), alongside the PR sync. Only issue numbers
  referenced in comments are kept, never the comment text.
- **Conflict tracking:** GitHub has no event for "a conflict started" or
  "was resolved", so each run compares mergeability with the previous run.
  The previous state (and the history) is read back from the published site,
  so there's nothing extra to store. Conflicts that already existed before the
  first run show their start as unknown.
- **Schedule is best effort:** GitHub delays or drops scheduled runs under
  load, so on a quiet repo the 20-minute cron may fire far less often (we've
  seen every 5-6 hours). The cron avoids the top of the hour, which is the
  busiest. For a guaranteed interval, have an outside scheduler call the
  workflow's `workflow_dispatch` API; don't keep a runner sleeping in a loop.
- **Keepalive:** GitHub pauses scheduled workflows in a public repo after 60
  days without activity. The workflow pushes an empty commit if nothing has
  been committed for 50 days.

## Local development

```bash
npm install
GITHUB_TOKEN=$(gh auth token) npm run sync   # writes public/data/
npm run dev                                   # http://localhost:5173
```

`npm run typecheck` checks both the page and the sync script.
`npm run check-config -- --schema` regenerates `pr-desk.config.schema.json`
after changing `src/lib/config.ts`.

## License

[Apache License 2.0](LICENSE).
