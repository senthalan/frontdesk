// Issue kind and outcome. Pure, like derive.ts: the page classifies issues
// from today's config, so changing a kind rule or a project takes effect on
// the next deploy without re-syncing.
//
// There's deliberately no "whose turn" here: an issue is judged by where it
// ended up — bugs and improvements get closed, feature requests reach the
// roadmap project.

import { businessDaysBetween, classifyAuthor, type GroupSource } from "./derive";
import type { IssuesConfig, PrDeskConfig } from "./config";
import type { IssueHistoryFile, IssueBoard, ProjectInfo, RawIssue, RawProjectItem } from "./snapshot";

export type IssueKind = "bug" | "improvement" | "feature" | "task" | "question" | "unclassified";
export type KindTab = "bug" | "improvement" | "feature" | "other";

export const KIND_TABS: { key: KindTab; label: string }[] = [
  { key: "bug", label: "Bugs" },
  { key: "improvement", label: "Improvements" },
  { key: "feature", label: "Features" },
  { key: "other", label: "Others" },
];

export function tabOf(kind: IssueKind): KindTab {
  return kind === "bug" || kind === "improvement" || kind === "feature" ? kind : "other";
}

const RULE_ORDER = ["bug", "improvement", "feature", "task", "question"] as const;

// GitHub issue type first; labels only when the type doesn't match a rule.
export function issueKind(issueType: string | null, labels: string[], cfg: IssuesConfig): IssueKind {
  const t = issueType?.toLowerCase();
  if (t) for (const k of RULE_ORDER) if (cfg.kinds[k].types.some((x) => x.toLowerCase() === t)) return k;
  const have = new Set(labels.map((l) => l.toLowerCase()));
  for (const k of RULE_ORDER) if (cfg.kinds[k].labels.some((x) => have.has(x.toLowerCase()))) return k;
  return "unclassified";
}

export type OutcomeTone = "neutral" | "info" | "violet" | "ok" | "warn" | "danger";

export type Outcome = {
  key: string;
  label: string;
  tone: OutcomeTone;
  open: boolean;
};

export type IssueItem = {
  id: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  group: string;
  groupSource: GroupSource;
  kind: IssueKind;
  tab: KindTab;
  outcome: Outcome;
  open: boolean;
  createdAt: string;
  updatedAt: string | null;
  closedAt: string | null;
  // Business days: open → now, closed → when it closed.
  ageDays: number;
  // Business days since the last update (open issues only).
  idleDays: number | null;
  issueType: string | null;
  labels: { name: string; color: string }[];
  highlights: string[];
  reason: string | null;
  milestone: string | null;
  assignees: string[];
  comments: number | null;
  reactions: number | null;
  linkedPrs: RawIssue["linkedPrs"];
  roadmapItem: RawProjectItem | null;
  triageItem: RawProjectItem | null;
  roadmapAddedAt: string | null;
};

const CLOSED_DONE: Record<KindTab, string> = {
  bug: "Closed · fixed",
  improvement: "Closed · done",
  feature: "Closed · delivered",
  other: "Closed · done",
};

function matchesPrefix(name: string, list: string[]): boolean {
  const n = name.toLowerCase();
  return list.some((p) => (p.endsWith("/") ? n.startsWith(p.toLowerCase()) : n === p.toLowerCase()));
}

type Projects = { roadmap: ProjectInfo | null; triage: ProjectInfo | null };

function projectsOf(board: IssueBoard | null): Projects {
  return {
    roadmap: board?.projects.find((p) => p.role === "roadmap") ?? null,
    triage: board?.projects.find((p) => p.role === "triage") ?? null,
  };
}

function openOutcome(
  tab: KindTab,
  kind: IssueKind,
  issue: RawIssue,
  roadmapItem: RawProjectItem | null,
  triageItem: RawProjectItem | null,
  projects: Projects,
  cfg: IssuesConfig,
): Outcome {
  if (tab === "bug" || tab === "improvement") {
    if (issue.linkedPrs.some((p) => p.state === "OPEN")) return { key: "fix_in_review", label: "Fix in review", tone: "info", open: true };
    const status = triageItem?.fields[cfg.triage?.statusField ?? "Status"];
    if (triageItem) return { key: `triage:${status ?? ""}`, label: status ?? "On triage board", tone: "neutral", open: true };
    // Only a bug off the triage board is a gap; improvements rarely go there.
    if (kind === "bug" && projects.triage?.ok) return { key: "untriaged", label: "Not on triage board", tone: "warn", open: true };
    return { key: "open", label: "Open", tone: "neutral", open: true };
  }
  if (tab === "feature") {
    if (projects.roadmap && !projects.roadmap.ok) return { key: "roadmap_unknown", label: "Roadmap unknown", tone: "neutral", open: true };
    if (!projects.roadmap) return { key: "open", label: "Open", tone: "neutral", open: true };
    if (roadmapItem) {
      const rejected = cfg.roadmap?.rejectedValues ?? [];
      if (Object.values(roadmapItem.fields).some((v) => rejected.includes(v))) {
        return { key: "rejected", label: "Rejected", tone: "danger", open: true };
      }
      const status = roadmapItem.fields[cfg.roadmap?.statusField ?? "Status"];
      return { key: `roadmap:${status ?? ""}`, label: status ? `Roadmap · ${status}` : "On roadmap", tone: "ok", open: true };
    }
    return { key: "not_on_roadmap", label: "Not on roadmap", tone: "warn", open: true };
  }
  if (kind === "task") return { key: "task", label: "Task", tone: "neutral", open: true };
  if (kind === "question") return { key: "question", label: "Question", tone: "neutral", open: true };
  return { key: "needs_type", label: "Needs a type", tone: "warn", open: true };
}

// Chip order for a tab: open outcomes first (project statuses in board
// order), then closed. Chips with no issues are left out by the view.
export function outcomeOrder(tab: KindTab, board: IssueBoard | null): string[] {
  const { roadmap, triage } = projectsOf(board);
  const closed = ["closed_done", "closed_not_planned"];
  if (tab === "bug" || tab === "improvement") {
    return ["untriaged", "open", ...(triage?.statusOptions ?? []).map((s) => `triage:${s}`), "triage:", "fix_in_review", ...closed];
  }
  if (tab === "feature") {
    return ["not_on_roadmap", "roadmap_unknown", "open", ...(roadmap?.statusOptions ?? []).map((s) => `roadmap:${s}`), "roadmap:", "rejected", ...closed];
  }
  return ["needs_type", "task", "question", ...closed];
}

export function deriveIssues(
  board: IssueBoard | null,
  history: IssueHistoryFile | null,
  config: PrDeskConfig,
  now: number,
): IssueItem[] {
  const cfg = config.issues;
  if (!cfg) return [];
  const projects = projectsOf(board);
  const bd = (from: string, to: number) => businessDaysBetween(Date.parse(from), to, config.businessDays);
  const highlight = (names: string[]) => names.filter((n) => matchesPrefix(n, cfg.highlightLabels));
  const out: IssueItem[] = [];

  for (const i of board?.open ?? []) {
    const labels = i.labels.map((l) => l.name);
    const kind = issueKind(i.issueType, labels, cfg);
    const tab = tabOf(kind);
    const roadmapItem = cfg.roadmap ? i.projects.find((p) => p.project === cfg.roadmap!.project) ?? null : null;
    const triageItem = cfg.triage ? i.projects.find((p) => p.project === cfg.triage!.project) ?? null : null;
    const { group, source } = classifyAuthor(i.author, config);
    out.push({
      id: `${i.repo}#${i.number}`,
      repo: i.repo,
      number: i.number,
      title: i.title,
      url: i.url,
      author: i.author,
      group,
      groupSource: source,
      kind,
      tab,
      outcome: openOutcome(tab, kind, i, roadmapItem, triageItem, projects, cfg),
      open: true,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      closedAt: null,
      ageDays: bd(i.createdAt, now),
      idleDays: bd(i.updatedAt, now),
      issueType: i.issueType,
      labels: i.labels,
      highlights: highlight(labels),
      reason: null,
      milestone: i.milestone,
      assignees: i.assignees,
      comments: i.comments,
      reactions: i.reactions,
      linkedPrs: i.linkedPrs,
      roadmapItem,
      triageItem,
      roadmapAddedAt: roadmapItem?.addedAt ?? null,
    });
  }

  for (const [repo, h] of Object.entries(history?.repos ?? {})) {
    for (const [number, title, author, created, closed, reason, issueType, labels, roadmapAt] of h.rows) {
      const kind = issueKind(issueType, labels, cfg);
      const tab = tabOf(kind);
      const createdAt = new Date(created * 1000).toISOString();
      const closedAt = new Date(closed * 1000).toISOString();
      const done = reason === "C";
      const reasonLabel = labels.find((l) => matchesPrefix(l, cfg.reasonLabels));
      const { group, source } = classifyAuthor(author, config);
      out.push({
        id: `${repo}#${number}`,
        repo,
        number,
        title,
        url: `https://github.com/${repo}/issues/${number}`,
        author,
        group,
        groupSource: source,
        kind,
        tab,
        outcome: done
          ? { key: "closed_done", label: CLOSED_DONE[tab], tone: "ok", open: false }
          : { key: "closed_not_planned", label: "Closed · not planned", tone: "neutral", open: false },
        open: false,
        createdAt,
        updatedAt: null,
        closedAt,
        ageDays: bd(createdAt, closed * 1000),
        idleDays: null,
        issueType,
        labels: labels.map((name) => ({ name, color: "" })),
        highlights: highlight(labels),
        reason: reasonLabel
          ? reasonLabel.slice(cfg.reasonLabels.find((p) => reasonLabel.toLowerCase().startsWith(p.toLowerCase()))?.length ?? 0)
          : reason === "D"
            ? "Duplicate"
            : null,
        milestone: null,
        assignees: [],
        comments: null,
        reactions: null,
        linkedPrs: [],
        roadmapItem: null,
        triageItem: null,
        roadmapAddedAt: roadmapAt ? new Date(roadmapAt * 1000).toISOString() : null,
      });
    }
  }
  return out;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
