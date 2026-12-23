# Front desk

A public front desk for an open-source project: what the community brought
in, whose move it is, and how the project responds over time.

- **Pull requests** by whose turn it is, how long they've waited against a
  review target, and what's stuck.
- **Issues** and **discussions** by where they ended up: fixed, on the
  roadmap, answered, or still waiting for a first reply.
- **Insights** on how that's changing, month by month and by group.

Built for projects that get outside contributions and need to stop them going
stale. It runs entirely on GitHub: a scheduled workflow fetches the data and
publishes a static page to GitHub Pages. No server, no database, no secrets
for public repos.

**We measure how the project responds, not individuals.** Speed and load are
only shown for the project and its groups; people appear by name only to show
what they have open.

## What it shows

| View | Shows |
| --- | --- |
| **Overview** | The landing page, a one-minute summary: how the project is responding compared with the 90 days before, what needs attention, and the same for each group. Every item opens the filtered view. |
| **PRs** | Every open PR, by what it needs and how long it has waited: past target first, then the rest, then what's waiting on authors. Filters for approved, no reviewer yet and more. Search matches reviewers too, so `?view=queue&q=<login>` is a bookmarkable personal queue. |
| **Issues** | What still needs sorting (no type, not triaged, no roadmap decision), then what's planned or in review. Filter by your types. Only with an `issues` block. |
| **Discussions** | What needs a follow-up (no reply, no accepted answer, no issue for an idea), then the rest. Filter by category. Only with a `discussions` block. |
| **Insights** | How each subject changes over time, for one group or all: 14 days to all time, compared with the period before. First-response times and how many PRs got none, issues opened vs closed and which types build up, discussions that got a reply. Click a week or month to list what's behind it. |
| **People** | Optional (`people.enabled`): everyone with a PR, issue or discussion, by group, and what each has open. |
| **About** | A guide for contributors: how soon to expect an answer, whose move it is, and what happens to an issue or discussion. Generated from the config. |

Every item opens in a side panel with its own link (`?pr=123`, `?issue=45`), so you can
share it, and Back closes it.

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
On author. Waits count business days in your timezone (weekends and holidays
left out) and turn amber at half the target and red past it. Badges flag
rebased, conflict resolved, was approved, pushed after approval, changes
requested and CI failing.

Authors are split into the **groups** you list (for example "Core team",
"Partner Co") and **Community** for everyone else, which opens first. Bot
activity (Dependabot, Copilot, your `bots` list, …) is left out everywhere, so
counts are a little lower than GitHub's.

## Set it up for your project

1. **Create your copy.** Click **Use this template** (or fork / copy this
   repository). It can live under your user or your organization, and doesn't
   have to be in the same org as the repos it tracks.
2. **Edit `desk.config.json`.** At minimum set `site.title` and `repos`; then
   add your groups, and `issues` / `discussions` blocks if you want them. See
   [Configuration](#configuration) and
   [`examples/desk.config.example.json`](examples/desk.config.example.json).
   Run `npm run check-config -- --online` to check that your labels, issue
   types, projects and categories exist.
3. **Turn on Pages.** Settings → Pages → Source: **GitHub Actions**.
4. **Run it.** Actions → **Sync and publish** → **Run workflow**, or just push
   a commit. After that it runs on a 20-minute schedule on its own.
5. **Optional: group requests.** Settings → Actions → General → Workflow
   permissions → tick **Allow GitHub Actions to create and approve pull
   requests**, so group changes made on the page can open config PRs.

Your desk is then at `https://<owner>.github.io/<repo>/`. Everything that's
yours is in `desk.config.json`, so pulling later changes from this repository
into your copy merges cleanly.

## Configuration

`desk.config.json` (editors autocomplete it, with a description of every
field, from `desk.config.schema.json`). Shared settings sit at the top; each
subject has its own block, and a block being there turns the subject on.

```jsonc
{
  "$schema": "./desk.config.schema.json",
  "site": { "title": "Acme Front Desk", "description": "…", "landing": "overview", "defaultGroup": "community" },
  "repos": ["acme/widget", "acme/widget-docs"],
  "calendar": { "timezone": "Europe/Berlin", "weekend": ["sat", "sun"], "holidays": ["2026-12-25"] },
  "groups": [
    { "key": "core", "label": "Core team", "members": ["alice", "bob"] },
    { "key": "partner", "label": "Partner Co", "members": ["carol"] }
  ],
  "community": { "label": "Community", "members": [] },
  "bots": ["acme-release-bot"],
  "pulls": { "targets": { "firstReview": 2, "reReview": 2, "merge": 1 } },
  "issues": { … },        // see Issues
  "discussions": { … },   // see Discussions
  "people": { "enabled": false }
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `site.title`, `site.description` | `"Front desk"` | Page heading. |
| `site.landing` | `"overview"` | View the page opens on: `overview`, `pulls`, `issues` or `discussions`. |
| `site.defaultGroup` | `"community"` | Group selected first on PRs, Issues, Discussions and Insights (Overview shows them all): a group key, `community` or `all`. |
| `repos` | required | `owner/name` of each repository to track. |
| `calendar.timezone` | `"UTC"` | IANA timezone that defines your working days and months. |
| `calendar.weekend` | `["sat", "sun"]` | Days off, by name (`mon` … `sun`). |
| `calendar.holidays` | `[]` | Dates (`YYYY-MM-DD`) that don't count toward waiting time. |
| `groups[]` | `[]` | Your groups. `key` is lowercase and can't be `community`; `members` are GitHub logins. |
| `community.label` | `"Community"` | Name of the everyone-else group. |
| `community.members` | `[]` | Optional: authors listed here count as Community even if a group also lists them. |
| `bots` | `[]` | Extra logins to ignore, on top of the built-in list (Dependabot, Renovate, Copilot, CodeRabbit, …). |
| `pulls.targets` | `2 / 2 / 1` | Business days allowed for a first review, a re-review after an update, and merging an approved PR. `"pulls": false` turns PRs off (an issues-only desk). |
| `issues` | off | Track issues; see [Issues](#issues). |
| `discussions` | off | Track discussions; see [Discussions](#discussions). |
| `people.enabled` | `false` | Show the People view and person panels. Off, a name links to the GitHub profile. |

An author's group comes only from these lists: listed in a group's `members`
→ that group; otherwise → Community. Nothing is inferred from GitHub
profiles. Unknown fields are ignored.

`npm run check-config` validates the file without calling GitHub; the
workflow runs it before every sync and stops on an error (the site keeps the
previous deploy). `npm run check-config -- --online` also checks, with a
token, that every repo, label, issue type, project field and value, and
discussion category exists; the workflow runs that too, as warnings.

### Groups from the page

Every side panel (open PR, merged PR, issue, discussion, person) has the same
**Group** line: the current group and **Move to [group] · Add to changes**.
Changes from anywhere collect in a bar at the bottom of the page, and
**Request on GitHub** sends them as one prefilled issue, with one
``- add `login` to **Group** [key]`` line per person (up to 50; `community`
means "in no group"). **or request now** sends just that one person. When the
issue is submitted, the **Group request** workflow edits `desk.config.json`,
opens one pull request that closes the issue, and comments the link; a
maintainer still reviews and merges it. People already in that group, or
unknown groups, are noted and skipped. Batch changes into one request rather
than sending many: separate PRs that all edit the same list conflict with
each other. This needs Issues enabled and the Actions setting in step 5.

### Issues

Add an `issues` block to get an **Issues** view. There's no "whose turn" for
issues: each one is judged by its outcome. You list the **kinds** of issue
(in tab order), how each is recognized, and how it's judged:

```jsonc
"issues": {
  "projects": {
    "roadmap": { "number": 6, "fields": ["Track"], "rejectedValues": ["Rejected"] },
    "triage": { "number": 4 }
  },
  "kinds": [
    { "key": "bug", "tab": "Bugs", "mode": "fix", "types": ["Bug"], "labels": ["bug"], "project": "triage", "untriaged": true },
    { "key": "improvement", "tab": "Improvements", "mode": "fix", "labels": ["enhancement"], "closedLabel": "Closed · done" },
    { "key": "feature", "tab": "Features", "mode": "roadmap", "types": ["Feature"], "project": "roadmap" },
    { "key": "task", "tab": "Others", "mode": "plain", "label": "Task", "types": ["Task"] },
    { "key": "question", "tab": "Others", "mode": "plain", "label": "Question", "labels": ["question"] }
  ]
}
```

An issue's kind is the first kind whose `types` has its GitHub issue type;
failing that, the first whose `labels` it carries. Issues no kind matches go
to the last tab as **Needs a type**. Kinds that share a `tab` share a mode.

| Mode | Outcomes |
| --- | --- |
| `fix` | its status on `project` (with `untriaged`, those not on it are flagged), **Fix in review** when a linked PR is open, then **Closed · fixed** (or your `closedLabel`) or **Closed · not planned** |
| `roadmap` | **Not on roadmap**, or **Roadmap · *status*** on `project`, **Rejected** (a field value in `rejectedValues`), then closed |
| `plain` | the kind's `label` (e.g. **Task**) while open, then closed |

| Field | Default | Meaning |
| --- | --- | --- |
| `issues.projects.<name>` | `{}` | `{ number, owner?, statusField, fields, rejectedValues }`: a GitHub Project (v2) the kinds refer to by `<name>`. `fields` are extra single-select fields shown in the issue panel. |
| `issues.kinds[]` | Bugs, Improvements, Features, Others (no projects) | `{ key, tab, mode, label?, types, labels, project?, untriaged?, closedLabel? }` as above. |
| `issues.labels.closeReason` | `["Resolution/"]` | Label prefixes shown as the reason an issue was closed. |
| `issues.labels.highlight` | `Severity/`, `Priority/`, `good first issue` | Labels shown next to titles (a trailing `/` makes it a prefix). |

The view goes **tab → group → outcome**, 25 per page (page, tab, outcome and
sort are kept in the URL). Insights shows median time to close for `fix`
kinds and median time to reach the roadmap for `roadmap` kinds.

Projects must be **public**: the sync stops with an error on a private one,
and only the configured projects and fields are ever written to the page (a
token can see private projects that the public can't). Reading organization
projects needs a token with Projects read access: the built-in Actions token
can't, so add a `DESK_TOKEN` secret (fine-grained, organization **Projects:
read**, plus read access to the repos). Without it the view still works and
shows project status as unknown.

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
issue's outcome is shown.

## Private repositories

The workflow's built-in token can read any public repository. To track
private ones, add a repository secret `DESK_TOKEN` holding a fine-grained
personal access token with read access to those repos. Publishing Pages from
a private repository needs a paid GitHub plan, and the page is public unless
your plan supports private Pages.

## How it works

```
schedule (every 20 min, best effort)
  └─ npm run sync      cli/sync.ts → public/data/config.json, pr-board.json,
                       history.json, state.json (+ issue-board.json,
                       issue-history.json with `issues`, discussion-board.json
                       with `discussions`)
  └─ npm run build     Vite → dist/
  └─ deploy            GitHub Pages
browser
  └─ loads data/config.json, the PR board and a small precomputed overview,
     then each subject's files as its views open, and works out stages,
     outcomes and wait times locally, so they stay current between syncs
```

- **API cost:** about 1 + open/10 GraphQL calls per repo for open PRs, plus
  usually one more for new merges; open/100 + open/25 for issues; n/100 + n/20
  for discussions. Open PRs and discussions are re-fetched only when they
  changed since the previous run (with a full refetch daily). About 100 calls
  for a full run and 60 for a usual one, for a repo with 230 open PRs, 900
  open issues and 320 discussions: well within the built-in token's hourly
  limit.
- **Landing page:** about 61 KB of JavaScript and 40 KB of data, gzipped,
  for that repo; other views load their code and data when opened. The
  page only re-downloads a data file when its content changed.
- **History:** the first run backfills every merged PR and closed issue
  (resumed over several runs for very large repos); later runs only add new
  ones. History is read back from the published site each run, so there's
  nothing extra to store.
- **Conflict tracking:** GitHub has no event for "a conflict started" or
  "was resolved", so each run compares mergeability with the previous run.
  Conflicts that already existed before the first run show their start as
  unknown.
- **Schedule is best effort:** GitHub delays or drops scheduled runs under
  load, so on a quiet repo the 20-minute cron may fire far less often (we've
  seen every 5-6 hours). For a guaranteed interval, have an outside scheduler
  call the workflow's `workflow_dispatch` API; don't keep a runner sleeping in
  a loop.
- **Keepalive:** GitHub pauses scheduled workflows in a public repo after 60
  days without activity. The workflow pushes an empty commit if nothing has
  been committed for 50 days.

## Local development

```bash
npm install
GITHUB_TOKEN=$(gh auth token) npm run sync   # writes public/data/
npm run dev                                   # http://localhost:5173
npm test                                      # unit tests + golden output
```

`npm run typecheck` checks both the page and the sync code.
`npm run check-config -- --schema` regenerates `desk.config.schema.json`
after changing `src/core/config.ts`. See [AGENTS.md](AGENTS.md) for how it's
built.

## License

[Apache License 2.0](LICENSE).
