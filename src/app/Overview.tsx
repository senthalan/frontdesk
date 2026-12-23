import { useEffect, useMemo, type ReactNode } from "react";
import { groupKeys } from "../core/groups";
import { subjectOn } from "../core/subjects";
import { targetsOf, type DerivedPr } from "../subjects/pulls/derive";
import { checksFailing, inFilter, isUnassigned } from "../subjects/pulls/queue";
import type { OverviewScope } from "../subjects/overview-file";
import { Bars } from "../ui/Bars";
import { EmptyList, PageTitle } from "../ui/FilterBar";
import { durationText } from "../ui/Parts";
import { ALL, inGroup, inRepo, useDesk, type View } from "./desk";
import { RepoBar } from "./GroupBar";
import { ViewLink } from "./links";
import { FEW, onTimeChange, pct, verdict } from "./verdict";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GOOD = "text-ok-fg";
const BAD = "text-danger-fg";
const FLAT = "text-muted";

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const toSortTotal = (s: OverviewScope) => Object.values(s.issues?.toSort ?? {}).reduce((a, b) => a + b, 0);

// What's waiting on us right now, from the live queue (waits tick).
function live(prs: DerivedPr[]) {
  const us = inFilter(prs, "us");
  const past = inFilter(prs, "past");
  const approved = inFilter(prs, "approved");
  return {
    us: us.length,
    past: past.length,
    longest: Math.round(past.reduce((m, p) => Math.max(m, p.waitingBusinessDays ?? 0), 0)),
    unassigned: past.filter(isUnassigned).length,
    approved: approved.length,
    approvedPast: approved.filter((p) => p.sla === "breach").length,
    approvedFailing: approved.filter(checksFailing).length,
  };
}

type Fact = { label: string; value: string; note: string; tone: string };

// The same four figures for the project and for each group.
function facts(s: OverviewScope, now: ReturnType<typeof live>, pullsOn: boolean, short: boolean): Fact[] {
  const out: Fact[] = [];
  const recent = s.pulls?.recent;
  const before = s.pulls?.before;
  if (recent?.withinTarget != null) {
    const d = onTimeChange(s);
    const was = before?.withinTarget != null ? `${pct(before.withinTarget)}%` : null;
    out.push({
      label: "First responses on time",
      value: `${pct(recent.withinTarget)}%`,
      note: was == null ? "" : short ? `was ${was}` : d === 0 ? "no change" : `${d! < 0 ? "down" : "up"} from ${was}`,
      tone: d == null || Math.abs(d) < 5 ? FLAT : d < 0 ? BAD : GOOD,
    });
  }
  if (recent?.medianFirstResponseH != null) {
    const a = recent.medianFirstResponseH;
    const b = before?.medianFirstResponseH ?? null;
    out.push({
      label: "Typical first response",
      value: durationText(a),
      note: b == null ? "" : short ? `was ${durationText(b)}` : `${a > b ? "up" : "down"} from ${durationText(b)}`,
      tone: b == null ? FLAT : a > b ? BAD : GOOD,
    });
  }
  if (pullsOn) out.push({ label: "PRs past target", value: String(now.past), note: `of ${now.us} ${short ? "on us" : "waiting on us"}`, tone: FLAT });
  if (s.issues) {
    const net = s.issues.opened - s.issues.closed;
    out.push({
      label: "Open issues",
      value: s.issues.open.toLocaleString(),
      note: net === 0 ? "level" : `${net > 0 ? "up" : "down"} ${Math.abs(net)}${short ? "" : " in 90 days"}`,
      tone: net > 0 ? BAD : net < 0 ? GOOD : FLAT,
    });
  }
  return out;
}

// The landing page, as a summary for someone with a minute: how the whole
// project is doing, what needs attention, then the same for each group. It
// shows every group at once, so it has no group filter. PRs come live from the
// board; everything else is precomputed in overview.json, so landing here
// doesn't download the histories or the issue and discussion boards.
export default function Overview() {
  const desk = useDesk();
  const { config, repo, need, labelOf, overview: ov } = desk;
  useEffect(() => need(["overview"]), [need]);
  const pullsOn = subjectOn(config, "pulls");
  const scope = ov?.scopes[repo]?.[ALL] ?? null;
  const prs = useMemo(() => inRepo(desk.prs, repo), [desk.prs, repo]);
  const now = useMemo(() => live(prs), [prs]);
  const groups = groupKeys(config);

  if (!ov || !scope || (pullsOn && !desk.board)) {
    const error = desk.overviewError ?? (pullsOn ? desk.boardError : null);
    return <EmptyList>{error ? `Couldn’t load the overview: ${error}` : "Loading…"}</EmptyList>;
  }

  const targets = targetsOf(config);
  const sort = scope.issues?.toSort;
  const month = (iso: string) => MONTHS[new Date(iso).getMonth()];
  const needs = (n: number, what: string) => (n ? [`${n} ${n === 1 ? "needs" : "need"} ${what}`] : []);
  const reasons = sort
    ? [
        ...needs(sort.type, "a type"),
        ...needs(sort.triage, "triage"),
        ...needs(sort.roadmap, "a roadmap decision"),
        ...(sort.rejected ? [`${sort.rejected} rejected but still open`] : []),
      ]
    : [];

  type Ask = { n: number; what: string; why: string; view: View; params: Record<string, string> };
  const all: Ask[] = [
    {
      n: now.past,
      what: now.past === 1 ? "pull request is past target" : "pull requests are past target",
      why: `The longest has waited ${count(now.longest, "business day", "business days")}.${now.unassigned ? ` ${now.unassigned} ${now.unassigned === 1 ? "has" : "have"} no reviewer.` : ""}`,
      view: "queue",
      params: { filter: "past" },
    },
    {
      n: now.approved,
      what: now.approved === 1 ? "approved pull request is waiting to merge" : "approved pull requests are waiting to merge",
      why: `${now.approvedPast} past the ${targets.merge}-day merge target, ${now.approvedFailing} with failing checks.`,
      view: "queue",
      params: { filter: "approved" },
    },
    {
      n: toSortTotal(scope),
      what: toSortTotal(scope) === 1 ? "issue needs sorting" : "issues need sorting",
      why: `${reasons.length > 1 ? `${reasons.slice(0, -1).join(", ")} and ${reasons[reasons.length - 1]}` : reasons.join("")}.`,
      view: "issues",
      params: { filter: "sort" },
    },
    {
      n: scope.discussions?.followUp ?? 0,
      what: scope.discussions?.followUp === 1 ? "discussion needs a follow-up" : "discussions need a follow-up",
      why: `No reply, no accepted answer or no linked issue, out of ${scope.discussions?.open ?? 0} open.`,
      view: "discussions",
      params: {},
    },
  ];
  const asks = all.filter((a) => a.n > 0);

  return (
    <>
      <RepoBar />
      <PageTitle title={verdict(scope)}>{groups.length > 1 ? "Whole project, l" : "L"}ast 90 days compared with the 90 days before.</PageTitle>

      <dl className="mb-10 pt-4 border-t border-fg grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5">
        {facts(scope, now, pullsOn, false).map((f) => (
          <div key={f.label} className="flex flex-col">
            <dt className="text-sm">{f.label}</dt>
            <dd className="mt-1 text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums">{f.value}</dd>
            <dd className={`mt-1 text-sm ${f.tone}`}>{f.note}</dd>
          </div>
        ))}
      </dl>

      <Section title="What needs attention">
        {asks.length === 0 ? (
          <p className="text-sm text-muted">Nothing right now.</p>
        ) : (
          <ul className="grid md:grid-cols-2 gap-x-12">
            {asks.map((a) => (
              <li key={a.what} className="py-3.5 border-t border-border grid grid-cols-[64px_minmax(0,1fr)] gap-3">
                <strong className="text-2xl leading-tight font-semibold tabular-nums">{a.n.toLocaleString()}</strong>
                <div>
                  <ViewLink view={a.view} params={{ group: ALL, ...a.params }} className="text-[15px] font-semibold hover:underline">
                    {a.what}
                  </ViewLink>
                  <p className="mt-0.5 text-sm text-muted">{a.why}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {groups.length > 1 && (
        <Section title="By group">
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {groups.map((g) => (
              <GroupCard key={g} name={labelOf(g)} group={g} scope={ov.scopes[repo]?.[g] ?? {}} prs={inGroup(prs, g)} />
            ))}
          </div>
        </Section>
      )}

      <div className="grid md:grid-cols-2 gap-x-12 gap-y-10">
        {scope.pulls && scope.pulls.onTime.some((x) => x != null) && (
          <Bars
            title="First responses on time"
            line="Share of merged PRs, by 90-day period"
            gap="16px"
            max={1}
            bars={scope.pulls.onTime.map((x, i) => ({
              label: `${month(ov.periods[i].from)} to ${month(ov.periods[i].to)}`,
              value: x,
              text: x == null ? "–" : `${pct(x)}%`,
            }))}
          />
        )}
        {scope.issues && (
          <Bars
            title="Open issues"
            line={`${scope.issues.opened.toLocaleString()} opened and ${scope.issues.closed.toLocaleString()} closed in the last 90 days`}
            gap="6px"
            max={Math.max(...scope.issues.openByMonth)}
            bars={scope.issues.openByMonth.map((n, i) => ({ label: MONTHS[Number(ov.months[i].slice(5)) - 1], value: n, text: String(n) }))}
          />
        )}
      </div>
      {scope.pulls && (
        <p className="mt-7 text-xs text-muted">
          On time means a first response within {count(targets.firstReview, "business day", "business days")}. It counts merged PRs only, so PRs still
          waiting aren&apos;t in the percentage; they show up under past target.
        </p>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-11">
      <h2 className="mb-2.5 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function GroupCard({ name, group, scope, prs }: { name: string; group: string; scope: OverviewScope; prs: DerivedPr[] }) {
  const { config } = useDesk();
  const now = live(prs);
  const sorting = toSortTotal(scope);
  const follow = scope.discussions?.followUp ?? 0;
  const focus = [
    now.unassigned && `${count(now.unassigned, "overdue PR has", "overdue PRs have")} no reviewer`,
    now.approved && `${count(now.approved, "approved PR", "approved PRs")} waiting to merge`,
    sorting && `${count(sorting, "issue needs", "issues need")} sorting`,
    follow && `${count(follow, "discussion needs", "discussions need")} a follow-up`,
  ].filter((x): x is string => !!x);
  const merged = scope.pulls?.recent.merged ?? 0;
  const link = "text-sm text-accent hover:underline";
  return (
    <section className="flex flex-col rounded-lg border border-border bg-panel p-5">
      <h3 className="text-base font-semibold">{name}</h3>
      <p className="mt-1 mb-3.5 text-sm md:min-h-10">{verdict(scope)}.</p>
      <dl className="text-sm">
        {facts(scope, now, subjectOn(config, "pulls"), true).map((f) => (
          <div key={f.label} className="py-2 border-t border-border flex justify-between gap-3">
            <dt>{f.label}</dt>
            <dd className="text-right tabular-nums">
              <strong className="font-semibold">{f.value}</strong> <span className={`text-xs ${f.tone}`}>{f.note}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex-1 py-3 border-t border-border text-sm">
        <h4 className="font-semibold">Focus on</h4>
        {focus.length ? (
          <ul className="mt-1 pl-4 list-disc space-y-0.5">{focus.map((f) => <li key={f}>{f}</li>)}</ul>
        ) : (
          <p className="mt-1 text-muted">Nothing right now.</p>
        )}
        {merged > 0 && merged < FEW && (
          <p className="mt-2 text-xs text-muted">Response figures cover only {count(merged, "merged PR", "merged PRs")}, so they move easily.</p>
        )}
      </div>
      <div className="pt-3 border-t border-border flex gap-5">
        {subjectOn(config, "pulls") && <ViewLink view="queue" params={{ group }} className={link}>See PRs</ViewLink>}
        {subjectOn(config, "issues") && <ViewLink view="issues" params={{ group }} className={link}>See issues</ViewLink>}
      </div>
    </section>
  );
}
