// Generic UI pieces shared by every subject: pills, avatars and
// time formatting.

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

export function OutcomePill({ outcome }: { outcome: Outcome }) {
  return <Pill tone={outcome.tone}>{outcome.label}</Pill>;
}

