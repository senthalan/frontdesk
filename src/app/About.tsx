import { useEffect, type ReactNode } from "react";
import type { IssueKindConfig } from "../core/config";
import { pctText, plural } from "../core/format";
import { subjectOn } from "../core/subjects";
import { issueTabs, type IssueTab } from "../subjects/issues/derive";
import { targetsOf } from "../subjects/pulls/derive";
import { NEEDS, inFilter } from "../subjects/pulls/queue";
import { PageTitle } from "../ui/FilterBar";
import { ALL, useDesk } from "./desk";
import { ViewLink } from "./links";

const LINK = "text-accent hover:underline";

function issueText(t: IssueTab): string {
  const kind: IssueKindConfig | undefined = t.kinds.find((k) => k.project) ?? t.kinds[0];
  if (t.mode === "roadmap") return "It needs a roadmap decision first. Once it’s on the roadmap, its status shows here.";
  if (t.mode === "plain") return "It stays open until it’s done. If a pull request is open for it, that shows here.";
  const fix = "When a fix is in review, that shows here, and merging it closes the issue.";
  if (!kind?.project) return fix;
  return kind.untriaged ? `It’s triaged first. ${fix}` : `It can get a status on the ${kind.project} board. ${fix}`;
}

const DISCUSSION_TEXT = {
  answer: "It needs a follow-up until a reply is marked as the answer.",
  idea: "It needs a follow-up until a reply links an issue for it.",
  list: "It needs a follow-up until someone other than you replies.",
};

// A contributor's guide to the page: how fast to expect an answer, whose move
// it is, what happens to an issue or a discussion. Plain language, and
// generated from the config and the same wording the lists use, so it can't
// drift from what the page does.
export default function About() {
  const { config, need, overview, prs, board } = useDesk();
  useEffect(() => need(["overview"]), [need]);
  const pullsOn = subjectOn(config, "pulls");
  const targets = targetsOf(config);
  const stats = overview?.scopes[""]?.[ALL]?.pulls?.recent;
  const us = inFilter(prs, "us").length;
  const past = inFilter(prs, "past").length;

  return (
    <article className="text-sm leading-relaxed">
      <PageTitle title="What to expect when you contribute">
        How this page tracks{" "}
        {config.repos.map((r, i) => (
          <span key={r}>
            {i > 0 && (i === config.repos.length - 1 ? " and " : ", ")}
            <a href={`https://github.com/${r}`} className={LINK} target="_blank" rel="noreferrer">{r}</a>
          </span>
        ))}
        , and what its words mean.
      </PageTitle>

      {pullsOn && (
        <>
          <Section title="How soon we answer">
            <dl className="grid sm:grid-cols-3 gap-x-8 gap-y-4">
              <Target days={targets.firstReview}>for a first review or comment</Target>
              <Target days={targets.reReview}>for another look after you update it</Target>
              <Target days={targets.merge}>to merge once it’s approved</Target>
            </dl>
            <p className="mt-4 text-muted">
              These are targets for pull requests, not promises, in business days.
              {stats?.withinTarget != null && ` Over the last 90 days, ${pctText(stats.withinTarget)} of first responses came on time.`}
              {board && us > 0 && ` Right now, ${past} of the ${us} pull requests waiting on us ${past === 1 ? "is" : "are"} past target.`}{" "}
              <ViewLink view="insights" params={{ group: ALL }} className={LINK}>See how that’s changing</ViewLink>
            </p>
          </Section>

          <Section title="Whose move it is">
            <p>
              Every open pull request says what it needs next. To find yours, search for your GitHub username on the{" "}
              <ViewLink view="queue" params={{ group: ALL }} className={LINK}>PRs page</ViewLink>.
            </p>
            <div className="mt-4 grid md:grid-cols-2 gap-4">
              <Moves
                title="Our move"
                rows={[
                  [NEEDS.first, "Nobody but you has reviewed it or commented yet."],
                  [NEEDS.again, "You pushed or replied after the last review."],
                  [NEEDS.merge, "It’s approved and nothing is in the way."],
                  [NEEDS.checks, "It’s approved, but its checks are failing."],
                  [NEEDS.resolve, "It’s approved, and you let maintainers edit the branch, so we can fix the conflicts."],
                ]}
              />
              <Moves
                title="Your move"
                rows={[
                  [NEEDS.respond, "A reviewer spoke last. Push a change or reply, and it comes back to us."],
                  [NEEDS.conflict, "It conflicts with the base branch. Update it, and it comes back to us."],
                  [NEEDS.draft, "Mark it ready for review when you want us to look."],
                ]}
              />
            </div>
            <p className="mt-3 text-muted">
              Bots don&apos;t count: their reviews and comments never move a pull request or stop the clock.
            </p>
          </Section>
        </>
      )}

      {config.issues && (
        <Section title="What happens to an issue">
          <p>
            Issues have no response target. Each shows where it stands, and a new one usually starts under “Needs sorting” until someone
            gives it a type{config.issues.kinds.some((k) => k.untriaged || k.mode === "roadmap") ? " and makes the first call on it" : ""}.
          </p>
          <Rows rows={issueTabs(config.issues).map((t) => [t.label, issueText(t)])} />
        </Section>
      )}

      {config.discussions && (
        <Section title="What happens to a discussion">
          <p>Discussions have no response target either. What counts as followed up depends on the category.</p>
          <Rows rows={Object.entries(config.discussions.categories).map(([c, mode]) => [c, DISCUSSION_TEXT[mode]])} />
        </Section>
      )}
    </article>
  );
}

// The heading beside its text on a wide screen, above it on a narrow one.
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-7 border-t border-border grid lg:grid-cols-[260px_minmax(0,1fr)] gap-x-10 gap-y-3">
      <h2 className="text-lg leading-snug font-semibold">{title}</h2>
      <div className="min-w-0 max-w-[860px]">{children}</div>
    </section>
  );
}

function Target({ days, children }: { days: number; children: ReactNode }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt>{children}</dt>
      <dd className="text-3xl font-semibold tracking-tight">{plural(days, "day")}</dd>
    </div>
  );
}

function Moves({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="rounded-lg border border-border bg-panel p-5">
      <h3 className="text-base font-semibold">{title}</h3>
      <dl className="mt-2">
        {rows.map(([what, why]) => (
          <div key={what} className="py-2.5 border-t border-border first:border-t-0">
            <dt className="font-medium">{what}</dt>
            <dd className="text-muted">{why}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mt-3 first:mt-0">
      {rows.map(([what, text]) => (
        <div key={what} className="py-2.5 border-t border-border first:border-t-0 sm:grid sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-4">
          <dt className="font-medium">{what}</dt>
          <dd className="text-muted">{text}</dd>
        </div>
      ))}
    </dl>
  );
}
