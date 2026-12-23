import { subjectOn } from "../core/subjects";
import { OUTCOME_ORDER } from "../subjects/discussions/derive";
import { issueTabs } from "../subjects/issues/derive";
import { STAGE_HINTS, STAGE_LABELS, STAGE_ORDER, targetsOf } from "../subjects/pulls/derive";
import { formatRelative } from "../ui/Parts";
import { useDesk } from "./desk";

const DAY_NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

const MODE_TEXT = {
  fix: "Judged by whether it gets fixed: closed, a fix in review (an open pull request closes it), or its status on the triage board.",
  roadmap: "Judged by whether it reaches the roadmap: on the roadmap project (and its status there), rejected, or not on it yet.",
  plain: "Open or closed.",
};

const CATEGORY_TEXT = {
  answer: "Answered (an answer was marked), replied but not answered, or no replies yet.",
  idea: "Linked to an issue (a reply links one), or no issue yet.",
  list: "Replied to by someone other than the author, or no replies yet.",
};

// What the page shows and what contributors can expect. Plain language,
// generated from the config so it can't drift from what the page does.
export default function About() {
  const { config, site, host } = useDesk();
  const targets = targetsOf(config);
  const cal = config.calendar;
  return (
    <article className="max-w-3xl space-y-6 text-sm leading-relaxed">
      <section>
        <h2 className="text-base font-semibold mb-1">What this page is</h2>
        <p>
          {config.site.description ?? "A public view of how this project responds to its community."} It covers{" "}
          {config.repos.map((r, i) => (
            <span key={r}>
              {i > 0 && (i === config.repos.length - 1 ? " and " : ", ")}
              <a href={`https://github.com/${r}`} className="font-mono underline" target="_blank" rel="noreferrer">{r}</a>
            </span>
          ))}
          . It's rebuilt from GitHub on a schedule; the data shown is from {site ? formatRelative(site.generatedAt) : "the last sync"}.
        </p>
        <p className="mt-2">
          <strong>We measure how the project responds, not individuals.</strong> Speed and load are only ever shown for the
          project and its groups. People appear by name only to show what they have open.
        </p>
      </section>

      {subjectOn(config, "pulls") && (
        <section>
          <h2 className="text-base font-semibold mb-1">Pull requests: what to expect</h2>
          <p>Our targets, in business days:</p>
          <ul className="list-disc pl-5 my-2">
            <li>a first review or comment within <strong>{targets.firstReview}</strong> day{targets.firstReview === 1 ? "" : "s"} of opening</li>
            <li>another look within <strong>{targets.reReview}</strong> day{targets.reReview === 1 ? "" : "s"} after you update it</li>
            <li>a merge within <strong>{targets.merge}</strong> day{targets.merge === 1 ? "" : "s"} of approval</li>
          </ul>
          <p>A wait turns amber at half the target and red past it. Each open pull request is in one stage, by whose move it is:</p>
          <table className="mt-2 w-full">
            <tbody>
              {[...STAGE_ORDER, "draft" as const].map((s) => (
                <tr key={s} className="border-t border-border align-top">
                  <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{STAGE_LABELS[s]}</td>
                  <td className="py-1.5 text-muted">{STAGE_HINTS[s]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-muted">Bots never move a pull request between stages, and their comments don&apos;t count as a review.</p>
        </section>
      )}

      {config.issues && (
        <section>
          <h2 className="text-base font-semibold mb-1">Issues</h2>
          <p>Issues have no turn or target: each is judged by where it ended up.</p>
          <table className="mt-2 w-full">
            <tbody>
              {issueTabs(config.issues).map((t) => (
                <tr key={t.key} className="border-t border-border align-top">
                  <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{t.label}</td>
                  <td className="py-1.5 text-muted">{MODE_TEXT[t.mode]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-muted">
            An issue&apos;s kind comes from its GitHub issue type, else its labels. “Needs sorting” means someone still has to make a
            call on it: it matches no kind, a bug hasn&apos;t been triaged, or a request has no roadmap decision.
          </p>
        </section>
      )}

      {config.discussions && (
        <section>
          <h2 className="text-base font-semibold mb-1">Discussions</h2>
          <table className="mt-2 w-full">
            <tbody>
              {Object.entries(config.discussions.categories).map(([c, mode]) => (
                <tr key={c} className="border-t border-border align-top">
                  <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{c}</td>
                  <td className="py-1.5 text-muted" title={OUTCOME_ORDER[mode].join(", ")}>{CATEGORY_TEXT[mode]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2 className="text-base font-semibold mb-1">Groups</h2>
        <p>
          Authors are split into the groups listed in the config ({config.groups.map((g) => g.label).join(", ") || "none"}); everyone
          else is <strong>{config.community.label}</strong>, shown first. Groups come only from those lists, never from GitHub
          profiles. If you&apos;re in the wrong group, any side panel lets you request a change; it opens an issue that a
          maintainer reviews.
        </p>
      </section>

      <section>
        <h2 className="text-base font-semibold mb-1">Business days</h2>
        <p>
          Times are counted in business days in {cal.timezone}, leaving out{" "}
          {cal.weekend.map((d) => DAY_NAMES[d]).join(" and ") || "no weekdays"}
          {cal.holidays.length ? ` and ${cal.holidays.length} listed holiday${cal.holidays.length === 1 ? "" : "s"}` : ""}.
        </p>
      </section>

      {host && (
        <p className="text-xs text-muted">
          Configured in{" "}
          <a className="underline" href={`https://github.com/${host}/blob/main/desk.config.json`} target="_blank" rel="noreferrer">
            desk.config.json
          </a>
          .
        </p>
      )}
    </article>
  );
}
