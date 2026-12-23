// Schema for desk.config.json — the one file a team edits.
//
// Shared settings sit at the top (site, repos, calendar, groups, bots); each
// subject has its own block, and a block being present turns the subject on
// (pull requests are on unless `"pulls": false`).
//
// Validated by the sync script (and `npm run check-config`); the parsed,
// defaults-filled result is published as data/config.json, so the browser
// never needs zod. Every field has a description: it becomes the editor's
// hover text through the generated JSON Schema.

import { z } from "zod";
import { RESERVED_GROUP, WEEKDAYS } from "./constants";
import { subjectOn } from "./subjects";

export { RESERVED_GROUP, WEEKDAYS };

const LOGIN = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(\[bot\])?$/, "not a GitHub login");
const REPO = z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, 'expected "owner/name"');
const KEY = z.string().regex(/^[a-z0-9-]+$/, "use lowercase letters, digits and dashes");

const SiteSchema = z
  .object({
    title: z.string().min(1).default("Front desk").describe("Page title."),
    description: z.string().optional().describe("One line under the title."),
    landing: z
      .enum(["overview", "pulls", "issues", "discussions"])
      .default("overview")
      .describe("View shown when the page opens without a view in the link."),
    defaultGroup: z
      .string()
      .default(RESERVED_GROUP)
      .describe('Group selected first on every view that has a group filter: a group key, "community" or "all".'),
  })
  .describe("How the page introduces itself.");

const CalendarSchema = z
  .object({
    timezone: z.string().min(1).default("UTC").describe("IANA timezone that business days and months are counted in."),
    weekend: z
      .array(z.enum(WEEKDAYS))
      .default(["sat", "sun"])
      .describe('Days that don\'t count toward waiting time, e.g. ["sat", "sun"].'),
    holidays: z
      .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD"))
      .default([])
      .describe("Dates (YYYY-MM-DD, local) that don't count toward waiting time, like weekends."),
  })
  .describe("Business days: all waiting times and ages are counted in them.");

const GroupSchema = z.object({
  key: KEY.refine((k) => k !== RESERVED_GROUP, `"${RESERVED_GROUP}" is reserved for everyone not in a group`).describe(
    "Short id used in links and group requests.",
  ),
  label: z.string().min(1).describe("Tab label."),
  members: z.array(LOGIN).default([]).describe("GitHub logins in this group. Anyone not listed in any group is community."),
});

const PullsSchema = z
  .object({
    targets: z
      .object({
        firstReview: z.number().positive().default(2).describe("Business days to the first review or comment."),
        reReview: z.number().positive().default(2).describe("Business days to look again after the author updates."),
        merge: z.number().positive().default(1).describe("Business days to merge once approved."),
      })
      .prefault({})
      .describe("Review targets, in business days. Waits turn amber past half the target and red past it."),
  })
  .describe("Pull requests: the queue, by whose turn it is.");

// A GitHub Project (v2). Only public projects can be used: the sync refuses a
// private one, because the page is public and a token may see projects the
// public can't.
const ProjectSchema = z.object({
  number: z.number().int().positive().describe("Project number (from its URL)."),
  owner: z.string().optional().describe("Organization or user that owns it. Defaults to the owner of the first repo."),
  statusField: z.string().default("Status").describe("Single-select field that gives an item's status."),
  fields: z.array(z.string()).default([]).describe("More single-select fields to show in the issue panel."),
  rejectedValues: z.array(z.string()).default([]).describe('A value of any of these fields means "rejected".'),
});

// How an issue kind is judged:
//   fix      closed, fix in review (an open PR closes it), its status on
//            `project`, or (with `untriaged`) not on that project yet
//   roadmap  on `project` (its status), rejected, or not on it
//   plain    open or closed
const KindSchema = z.object({
  key: KEY.describe("Short id for the kind (in links and the data)."),
  tab: z.string().min(1).describe("Its name in the Type filter (and the Insights tabs). Kinds sharing one must share a mode."),
  mode: z.enum(["fix", "roadmap", "plain"]).describe("How its issues are judged: fix, roadmap or plain."),
  label: z.string().optional().describe("Outcome label for open issues of a plain kind. Defaults to the key."),
  types: z.array(z.string()).default([]).describe("GitHub issue types of this kind (checked first)."),
  labels: z.array(z.string()).default([]).describe("Labels of this kind, when the issue type doesn't match any kind."),
  project: z.string().optional().describe("Name of a project in issues.projects (fix: triage status; roadmap: the roadmap)."),
  untriaged: z.boolean().default(false).describe('fix only: flag open issues that aren\'t on the project as "Not on triage board".'),
  closedLabel: z.string().optional().describe('Outcome label when closed as done. Defaults by mode: "fixed", "delivered", "done".'),
});

const DEFAULT_KINDS = [
  { key: "bug", tab: "Bugs", mode: "fix" as const, types: ["Bug"], labels: ["Type/Bug", "bug"] },
  { key: "improvement", tab: "Improvements", mode: "fix" as const, labels: ["Type/Improvement", "enhancement"], closedLabel: "Closed · done" },
  { key: "feature", tab: "Features", mode: "roadmap" as const, types: ["Feature"], labels: ["Type/New Feature"] },
  { key: "task", tab: "Others", mode: "plain" as const, label: "Task", types: ["Task"], labels: ["Type/Task"] },
  { key: "question", tab: "Others", mode: "plain" as const, label: "Question", labels: ["Type/Question", "question"] },
];

const IssuesSchema = z
  .object({
    projects: z
      .record(KEY, ProjectSchema)
      .default({})
      .describe("Public GitHub Projects the kinds refer to, by a name you choose."),
    kinds: z
      .array(KindSchema)
      .default(() => DEFAULT_KINDS.map((k) => KindSchema.parse(k)))
      .describe("Issue kinds, in the order they are listed. Issues that match none show as “Needs a type”."),
    labels: z
      .object({
        closeReason: z
          .array(z.string())
          .default(["Resolution/"])
          .describe('Label prefixes that explain why an issue was closed (e.g. "Resolution/").'),
        highlight: z
          .array(z.string())
          .default(["Severity/", "Priority/", "good first issue"])
          .describe("Labels shown next to an issue's title (prefixes ending in /, or whole names)."),
      })
      .prefault({}),
  })
  .describe("Issues, judged by outcome. Leave out to turn the Issues view off.");

// How each discussion category is judged:
//   answer  answerable (Q&A): answered or not
//   idea    turned into an issue: a comment or reply links one
//   list    replied to or not
const DiscussionsSchema = z
  .object({
    categories: z
      .record(z.string(), z.enum(["answer", "idea", "list"]))
      .default({ "Q&A": "answer", Ideas: "idea", General: "list" })
      .describe("Category name → answer, idea or list. Unlisted categories are left out; tabs follow this order."),
  })
  .describe("Discussions, judged by outcome. Leave out to turn the Discussions view off.");

export const ConfigSchema = z.object({
  site: SiteSchema.prefault({}),
  repos: z.array(REPO).min(1, "list at least one repo").describe('Repositories to track, as "owner/name".'),
  calendar: CalendarSchema.prefault({}),
  groups: z.array(GroupSchema).default([]).describe("Named groups of people. Everyone else is community."),
  community: z
    .object({
      label: z.string().min(1).default("Community").describe("Tab label for everyone not in a group."),
      members: z.array(LOGIN).default([]).describe("Listed here wins over a group listing."),
    })
    .prefault({}),
  bots: z.array(z.string()).default([]).describe("Extra logins to treat as bots, on top of the built-in list."),
  pulls: z
    .union([PullsSchema, z.literal(false)])
    .prefault({})
    .describe('Pull requests. On by default; false turns them off.'),
  issues: IssuesSchema.optional(),
  discussions: DiscussionsSchema.optional(),
  people: z
    .object({
      enabled: z.boolean().default(false).describe("Show the People view: each person's open work, by group."),
    })
    .prefault({})
    .describe("The People view. It lists what people have open; it never scores people."),
});

export type DeskConfig = z.infer<typeof ConfigSchema>;
export type CalendarConfig = DeskConfig["calendar"];
export type GroupConfig = DeskConfig["groups"][number];
export type PullsConfig = Exclude<DeskConfig["pulls"], false>;
export type IssuesConfig = NonNullable<DeskConfig["issues"]>;
export type IssueKindConfig = IssuesConfig["kinds"][number];
export type ProjectConfig = IssuesConfig["projects"][string];
export type DiscussionMode = NonNullable<DeskConfig["discussions"]>["categories"][string];

export function parseConfig(raw: unknown): DeskConfig {
  const config = ConfigSchema.parse(raw);
  const keys = new Set<string>();
  for (const g of config.groups) {
    if (keys.has(g.key)) throw new Error(`Duplicate group key "${g.key}"`);
    keys.add(g.key);
  }
  const dg = config.site.defaultGroup;
  if (dg !== RESERVED_GROUP && dg !== "all" && !keys.has(dg)) {
    throw new Error(`site.defaultGroup "${dg}" is not a group key, "community" or "all"`);
  }
  if (config.site.landing !== "overview" && !subjectOn(config, config.site.landing)) {
    throw new Error(`site.landing "${config.site.landing}" is a subject that isn't turned on`);
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: config.calendar.timezone });
  } catch {
    throw new Error(`calendar.timezone "${config.calendar.timezone}" is not a valid IANA timezone`);
  }
  if (config.issues) {
    const kinds = new Set<string>();
    const tabMode = new Map<string, string>();
    for (const k of config.issues.kinds) {
      if (kinds.has(k.key)) throw new Error(`Duplicate issue kind "${k.key}"`);
      kinds.add(k.key);
      const m = tabMode.get(k.tab);
      if (m && m !== k.mode) throw new Error(`issues.kinds: tab "${k.tab}" mixes modes ${m} and ${k.mode}`);
      tabMode.set(k.tab, k.mode);
      if (k.project && !config.issues.projects[k.project]) {
        throw new Error(`issues.kinds "${k.key}": project "${k.project}" is not in issues.projects`);
      }
      if (k.mode === "plain" && k.project) throw new Error(`issues.kinds "${k.key}": a plain kind has no project`);
      if (k.untriaged && k.mode !== "fix") throw new Error(`issues.kinds "${k.key}": untriaged is only for fix kinds`);
    }
    if (!config.issues.kinds.length) throw new Error("issues.kinds: list at least one kind");
  }
  return config;
}
