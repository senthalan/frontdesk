// Generic UI pieces shared by every subject: pills, chips, avatars, the
// pager and time formatting.

import type { Outcome } from "../core/outcome";

export type Tone = "neutral" | "info" | "violet" | "ok" | "warn" | "danger";

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: "border-border bg-bg text-muted",
  info: "border-info-border bg-info-bg text-info-fg",
  violet: "border-violet-border bg-violet-bg text-violet-fg",
  ok: "border-ok-border bg-ok-bg text-ok-fg",
  warn: "border-warn-border bg-warn-bg text-warn-fg",
  danger: "border-danger-border bg-danger-bg text-danger-fg",
};

export function Pill({ tone, children, title }: { tone: Tone; children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] leading-none ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

export function formatSpan(days: number | null): string {
  if (days == null) return "—";
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  if (days < 10) return `${days.toFixed(1).replace(/\.0$/, "")}d`;
  return `${Math.round(days)}d`;
}

// Hours in words, for a sentence or a headline figure: "7.4 hours", "1.4 days".
export function durationText(h: number): string {
  const n = h < 24 ? (h < 10 ? +h.toFixed(1) : Math.round(h)) : +(h / 24).toFixed(1);
  const unit = h < 24 ? "hour" : "day";
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function formatHours(h: number | null): string {
  return h == null ? "—" : formatSpan(h / 24);
}

export function Avatar({ login, size = 20 }: { login: string; size?: number }) {
  if (login.startsWith("team/")) {
    return (
      <span
        title={`@${login}`}
        className="inline-flex items-center justify-center rounded-full bg-border text-[9px] text-muted"
        style={{ width: size, height: size }}
      >
        T
      </span>
    );
  }
  return (
    <img
      src={`https://github.com/${login}.png?size=${size * 2}`}
      alt=""
      title={`@${login}`}
      width={size}
      height={size}
      loading="lazy"
      className="rounded-full bg-border shrink-0"
      style={{ width: size, height: size }}
    />
  );
}

export function AvatarStack({ logins, max = 4 }: { logins: string[]; max?: number }) {
  if (logins.length === 0) return <span className="text-xs text-muted">none</span>;
  return (
    <span className="inline-flex items-center">
      {logins.slice(0, max).map((l, i) => (
        <span key={l} className={i > 0 ? "-ml-1.5" : ""}>
          <Avatar login={l} size={20} />
        </span>
      ))}
      {logins.length > max && <span className="ml-1 text-xs text-muted">+{logins.length - max}</span>}
    </span>
  );
}

// Who has responded: people who submitted a review, then (labelled) people
// who only commented. "none" only when nobody but the author has responded.
export function formatRelative(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// Numbered pages: first, last, and one either side of the current page.
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const nums: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const btn = "min-w-[32px] px-2 py-1 rounded border text-sm";
  return (
    <nav className="flex items-center gap-1" aria-label="Pages">
      <button
        onClick={() => onPage(page - 1)}
        disabled={page <= 1}
        className={`${btn} border-border disabled:opacity-40 enabled:hover:border-muted`}
      >
        Prev
      </button>
      {nums.map((n, i) =>
        n === "…" ? (
          <span key={`gap${i}`} className="px-1 text-muted">…</span>
        ) : (
          <button
            key={n}
            onClick={() => onPage(n)}
            aria-current={n === page ? "page" : undefined}
            className={`${btn} ${n === page ? "bg-bg border-muted font-medium" : "border-border hover:border-muted text-muted"}`}
          >
            {n}
          </button>
        ),
      )}
      <button
        onClick={() => onPage(page + 1)}
        disabled={page >= pages}
        className={`${btn} border-border disabled:opacity-40 enabled:hover:border-muted`}
      >
        Next
      </button>
    </nav>
  );
}

// A filter chip (outcome filters in Issues and Discussions).
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`px-2.5 py-1 rounded-full border text-xs ${on ? "bg-bg border-muted text-fg font-medium" : "border-border text-fg hover:border-muted"}`}
    >
      {children}
    </button>
  );
}

export function OutcomePill({ outcome }: { outcome: Outcome }) {
  return <Pill tone={outcome.tone}>{outcome.label}</Pill>;
}

// Shared by the issue and discussion lists.
export type ListSort = "oldest" | "newest" | "idle" | "closed";
export const LIST_SORTS: { key: ListSort; label: string }[] = [
  { key: "oldest", label: "Oldest first" },
  { key: "newest", label: "Newest first" },
  { key: "idle", label: "Least recently updated" },
  { key: "closed", label: "Recently closed" },
];
export const PAGE_SIZE = 25;
