// Issues and discussions are judged by outcome (where they ended up), not by
// whose turn it is. Each subject derives its own outcomes in this shape.

export type OutcomeTone = "neutral" | "info" | "violet" | "ok" | "warn" | "danger";

export type Outcome = {
  key: string;
  label: string;
  tone: OutcomeTone;
  open: boolean;
};
