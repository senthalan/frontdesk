import type { DeskConfig } from "./config";

// Whether a subject is tracked. Kept out of config.ts so the page can use it
// without pulling in zod.
export function subjectOn(config: DeskConfig, subject: "pulls" | "issues" | "discussions"): boolean {
  return subject === "pulls" ? config.pulls !== false : !!config[subject];
}
