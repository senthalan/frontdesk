// The subjects the desk tracks. The header, Insights and the data loader go
// through this list instead of naming each subject; a subject's own code
// lives in its folder (derive, insights, sync, files, views).
//
// Keys are the ones links use (`?view=issues`, `?subject=prs`).

import type { DeskConfig } from "../core/config";
import { subjectOn } from "../core/subjects";

export type SubjectKey = "prs" | "issues" | "discussions";
export type SubjectView = "queue" | "issues" | "discussions";

export type Subject = {
  key: SubjectKey;
  view: SubjectView;
  label: string; // header tab
  insightsLabel: string; // Insights subject button
  enabled: (config: DeskConfig) => boolean;
};

export const SUBJECTS: Subject[] = [
  { key: "prs", view: "queue", label: "PRs", insightsLabel: "Pull requests", enabled: (c) => subjectOn(c, "pulls") },
  { key: "issues", view: "issues", label: "Issues", insightsLabel: "Issues", enabled: (c) => subjectOn(c, "issues") },
  { key: "discussions", view: "discussions", label: "Discussions", insightsLabel: "Discussions", enabled: (c) => subjectOn(c, "discussions") },
];

export function enabledSubjects(config: DeskConfig): Subject[] {
  return SUBJECTS.filter((s) => s.enabled(config));
}
