// PR-only pieces: stage pill, badges and timeline event labels.

import { STAGE_HINTS, STAGE_LABELS, type DerivedPr, type Stage } from "../derive";
import type { RawPrEvent } from "../files";
import { Pill, type Tone } from "../../../ui/Parts";

export const STAGE_TONE: Record<Stage, Tone> = {
  new: "info",
  on_author: "neutral",
  updated: "violet",
  approved: "ok",
  approved_conflict: "danger",
  conflict: "warn",
  draft: "neutral",
};

// Text colour for a wait (see prDue).
export const TONE_TEXT = { danger: "text-danger-fg", warn: "text-warn-fg", neutral: "text-muted" } as const;

export function StagePill({ stage }: { stage: Stage }) {
  return (
    <Pill tone={STAGE_TONE[stage]} title={STAGE_HINTS[stage]}>
      {STAGE_LABELS[stage]}
    </Pill>
  );
}

export function PrBadges({ pr }: { pr: DerivedPr }) {
  const b = pr.badges;
  return (
    <>
      {b.wasApproved && (
        <Pill tone="ok" title="This PR was approved before; the approval was dismissed or superseded by a later update">
          was approved
        </Pill>
      )}
      {b.conflictResolved && (
        <Pill tone="info" title="The conflict was resolved since a reviewer last looked">conflict resolved</Pill>
      )}
      {b.rebased && !b.conflictResolved && (
        <Pill tone="info" title="Force-pushed or merged the base branch after the last review">rebased</Pill>
      )}
      {b.pushedAfterApproval && pr.stage !== "approved_conflict" && (
        <Pill tone="warn" title="New commits landed after the approval">pushed after approval</Pill>
      )}
      {b.changesRequested && pr.stage !== "on_author" && (
        <Pill tone="warn" title="At least one reviewer's latest review requests changes">changes requested</Pill>
      )}
      {(pr.ciState === "FAILURE" || pr.ciState === "ERROR") && (
        <Pill tone="danger" title="Latest commit's checks failed">CI failing</Pill>
      )}
      {pr.mergeableUnknown && (
        <Pill tone="neutral" title="GitHub hadn't finished computing mergeability when this was fetched">
          merge status pending
        </Pill>
      )}
    </>
  );
}

export function eventLabel(e: RawPrEvent, author: string): { text: string; side: "author" | "reviewer" | "system" } {
  const isAuthor = "actor" in e && e.actor?.toLowerCase() === author.toLowerCase();
  switch (e.kind) {
    case "commit":
      return { text: e.merge ? "Merged the base branch in" : "Pushed a commit", side: "author" };
    case "force_push":
      return { text: `Force-pushed${e.actor ? ` (@${e.actor})` : ""}`, side: "author" };
    case "review": {
      const verb =
        e.state === "APPROVED"
          ? "Approved"
          : e.state === "CHANGES_REQUESTED"
            ? "Requested changes"
            : e.state === "DISMISSED"
              ? "Reviewed (later dismissed)"
              : "Reviewed";
      return { text: `${verb} — @${e.actor}`, side: isAuthor ? "author" : "reviewer" };
    }
    case "comment":
      return { text: `Commented — @${e.actor}`, side: isAuthor ? "author" : "reviewer" };
    case "ready":
      return { text: "Marked ready for review", side: "system" };
    case "dismissed":
      return {
        text: `Review dismissed${e.previousState ? ` (was ${e.previousState.toLowerCase().replace("_", " ")})` : ""}`,
        side: "system",
      };
  }
}
