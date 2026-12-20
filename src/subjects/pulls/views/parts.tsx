// PR-only pieces: stage and turn labels, wait chip, review activity, badges
// and timeline event labels.

import { STAGE_HINTS, STAGE_LABELS, type DerivedPr, type Stage, type Turn } from "../derive";
import type { RawPrEvent } from "../files";
import { Avatar, AvatarStack, Pill, formatSpan, type Tone } from "../../../ui/Parts";

export const STAGE_TONE: Record<Stage, Tone> = {
  new: "info",
  on_author: "neutral",
  updated: "violet",
  approved: "ok",
  approved_conflict: "danger",
  conflict: "warn",
  draft: "neutral",
};

export const TURN_LABELS: Record<Turn, string> = {
  reviewer: "Reviewer",
  maintainer: "Maintainer",
  team: "Us — can edit",
  author: "Author",
  none: "—",
};

export const TURN_HINTS: Record<Turn, string> = {
  reviewer: "Waiting on a reviewer",
  maintainer: "Waiting on a maintainer to merge",
  team: "Maintainers can push to this branch, so we can resolve the conflict ourselves",
  author: "Waiting on the PR author",
  none: "",
};

export function StagePill({ stage }: { stage: Stage }) {
  return (
    <Pill tone={STAGE_TONE[stage]} title={STAGE_HINTS[stage]}>
      {STAGE_LABELS[stage]}
    </Pill>
  );
}

export function WaitChip({ pr }: { pr: DerivedPr }) {
  if (pr.sla) {
    const tone: Tone = pr.sla === "breach" ? "danger" : pr.sla === "warn" ? "warn" : "ok";
    return (
      <Pill
        tone={tone}
        title={`${pr.waitingBusinessDays?.toFixed(1)} business days waiting · target ${pr.slaDays}d · ${formatSpan(pr.waitingDays)} calendar`}
      >
        {formatSpan(pr.waitingBusinessDays)}
      </Pill>
    );
  }
  return (
    <Pill tone="neutral" title={pr.onUs ? "Waiting" : "Calendar days in the author's court"}>
      {formatSpan(pr.waitingDays)}
    </Pill>
  );
}

export function ReviewActivity({ pr, max = 4 }: { pr: DerivedPr; max?: number }) {
  if (pr.reviewers.length === 0 && pr.commenters.length === 0) {
    return <span className="text-xs text-muted">none</span>;
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {pr.reviewers.length > 0 && <AvatarStack logins={pr.reviewers} max={max} />}
      {pr.commenters.length > 0 && (
        <span
          className="inline-flex items-center gap-1.5"
          title={`Commented without a review: ${pr.commenters.map((l) => `@${l}`).join(", ")}`}
        >
          <AvatarStack logins={pr.commenters} max={max} />
          <span className="text-[11px] text-muted">commented</span>
        </span>
      )}
    </span>
  );
}

// Everyone on the review side, including pending requests. Used by the
// Reviewer filter so "my queue" also finds PRs I've been asked to review;
// the Reviewers column shows only `pr.reviewers`.
export function reviewSide(pr: DerivedPr): string[] {
  return Array.from(new Set([...pr.approvers, ...pr.reviewers, ...pr.requestedReviewers]));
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
