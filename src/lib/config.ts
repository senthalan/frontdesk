// Schema for pr-desk.config.json — the one file a team edits.
//
// Validated by the sync script (and `npm run check-config`); the parsed,
// defaults-filled result is embedded in the published snapshot, so the
// browser never needs zod.

import { z } from "zod";
import { RESERVED_GROUP } from "./constants";

export { RESERVED_GROUP };

const LOGIN = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(\[bot\])?$/, "not a GitHub login");
const REPO = z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, 'expected "owner/name"');

const GroupSchema = z.object({
  key: z
    .string()
    .regex(/^[a-z0-9-]+$/, "use lowercase letters, digits and dashes")
    .refine((k) => k !== RESERVED_GROUP, `"${RESERVED_GROUP}" is reserved for everyone not in a group`),
  label: z.string().min(1),
  // GitHub logins in this group. Anyone not listed in any group is community.
  members: z.array(LOGIN).default([]),
});

// An issue is of a kind when its GitHub issue type is in `types`, or (with no
// matching type) when it carries one of `labels`. Matching ignores case.
const KindRule = z.object({
  types: z.array(z.string()).default([]),
  labels: z.array(z.string()).default([]),
});

// A GitHub Project (v2) owned by the repo owner's organization. Only public
// projects can be used: the sync refuses a private one, because the page is
// public and a token may see projects the public can't.
const ProjectRef = z.object({
  project: z.number().int().positive(),
  // Defaults to the owner of the first repo.
  owner: z.string().optional(),
  // Single-select field that gives an item's status.
  statusField: z.string().default("Status"),
  // More single-select fields to show in the issue panel.
  fields: z.array(z.string()).default([]),
  // A value of any of these fields that means "rejected".
  rejectedValues: z.array(z.string()).default([]),
});

const IssuesSchema = z.object({
  kinds: z
    .object({
      bug: KindRule.default({ types: ["Bug"], labels: ["Type/Bug", "bug"] }),
      improvement: KindRule.default({ types: [], labels: ["Type/Improvement", "enhancement"] }),
      feature: KindRule.default({ types: ["Feature"], labels: ["Type/New Feature"] }),
      task: KindRule.default({ types: ["Task"], labels: ["Type/Task"] }),
      question: KindRule.default({ types: [], labels: ["Type/Question", "question"] }),
    })
    .prefault({}),
  // Feature requests are "on the roadmap" when they're on this project.
  roadmap: ProjectRef.optional(),
  // Bugs and improvements show their status on this project, when on it.
  triage: ProjectRef.optional(),
  // Label prefixes that explain why an issue was closed (e.g. "Resolution/").
  reasonLabels: z.array(z.string()).default(["Resolution/"]),
  // Labels shown next to an issue's title in the list (prefixes, or whole names).
  highlightLabels: z.array(z.string()).default(["Severity/", "Priority/", "good first issue"]),
});

// How each discussion category is judged:
//   answer  answerable (Q&A): answered or not
//   idea    turned into an issue: a comment or reply links one
//   list    replied to or not
// Categories not listed are left out. Tabs follow this order.
const DiscussionsSchema = z.object({
  categories: z
    .record(z.string(), z.enum(["answer", "idea", "list"]))
    .default({ "Q&A": "answer", Ideas: "idea", General: "list" }),
});

export const ConfigSchema = z.object({
  title: z.string().min(1).default("PR desk"),
  description: z.string().optional(),
  repos: z.array(REPO).min(1, "list at least one repo"),
  groups: z.array(GroupSchema).default([]),
  community: z
    .object({
      label: z.string().min(1).default("Community"),
      // Optional: listed here wins over a group listing.
      members: z.array(LOGIN).default([]),
    })
    .default({ label: "Community", members: [] }),
  // Tab selected when the page opens: a group key or "community".
  defaultView: z.string().default(RESERVED_GROUP),
  // Review targets, in business days.
  targets: z
    .object({
      firstReviewDays: z.number().positive().default(2),
      reReviewDays: z.number().positive().default(2),
      mergeDays: z.number().positive().default(1),
    })
    .default({ firstReviewDays: 2, reReviewDays: 2, mergeDays: 1 }),
  businessDays: z
    .object({
      timezone: z.string().min(1).default("UTC"),
      // Monday-first: 0 = Mon … 6 = Sun.
      weekendDays: z.array(z.number().int().min(0).max(6)).default([5, 6]),
    })
    .default({ timezone: "UTC", weekendDays: [5, 6] }),
  // Extra logins to treat as bots, on top of the built-in list.
  bots: z.array(z.string()).default([]),
  // Optional: track issues too (an Issues view). Leave out to turn it off.
  issues: IssuesSchema.optional(),
  // Optional: track discussions too (a Discussions view).
  discussions: DiscussionsSchema.optional(),
});

export type PrDeskConfig = z.infer<typeof ConfigSchema>;
export type GroupConfig = PrDeskConfig["groups"][number];
export type IssuesConfig = NonNullable<PrDeskConfig["issues"]>;
export type ProjectRefConfig = NonNullable<IssuesConfig["roadmap"]>;
export type DiscussionMode = NonNullable<PrDeskConfig["discussions"]>["categories"][string];

export function parseConfig(raw: unknown): PrDeskConfig {
  const config = ConfigSchema.parse(raw);
  const keys = new Set<string>();
  for (const g of config.groups) {
    if (keys.has(g.key)) throw new Error(`Duplicate group key "${g.key}"`);
    keys.add(g.key);
  }
  if (config.defaultView !== RESERVED_GROUP && config.defaultView !== "all" && !keys.has(config.defaultView)) {
    throw new Error(`defaultView "${config.defaultView}" is not a group key, "community" or "all"`);
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: config.businessDays.timezone });
  } catch {
    throw new Error(`businessDays.timezone "${config.businessDays.timezone}" is not a valid IANA timezone`);
  }
  return config;
}
