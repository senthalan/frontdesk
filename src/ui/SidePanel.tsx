import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// Previous / Next through the list a panel was opened from. Set by Panels.
export type PanelNav = { index: number; count: number; go: (step: 1 | -1) => void } | null;
export const PanelNavContext = createContext<PanelNav>(null);

const FOCUSABLE = "a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
const BTN = "h-9 px-3 rounded border border-border bg-panel hover:border-muted text-sm";

// The right-hand panel every subject uses: dimmed backdrop, Escape or a
// backdrop click closes it, focus moves in and stays in (App puts it back on
// the row it was opened from).
export function SidePanel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const nav = useContext(PanelNavContext);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box.current)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (at === last || !box.current.contains(at))) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // A new item in the same panel starts at the top; focus stays on Next.
  useEffect(() => {
    if (!box.current) return;
    box.current.scrollTop = 0;
    if (!box.current.contains(document.activeElement)) box.current.focus();
  }, [label]);

  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={label}>
      <div aria-hidden="true" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside ref={box} tabIndex={-1} className="relative h-full w-full max-w-[460px] bg-panel border-l border-border overflow-y-auto p-5 focus:outline-none">
        <div className="flex items-center gap-2 mb-4">
          {nav && nav.count > 1 && (
            <>
              <button className={BTN} onClick={() => nav.go(-1)}>Previous</button>
              <button className={BTN} onClick={() => nav.go(1)}>Next</button>
              <span className="text-xs text-muted" aria-live="polite">{nav.index + 1} of {nav.count}</span>
            </>
          )}
          <button className={`${BTN} ml-auto`} onClick={onClose}>Close</button>
        </div>
        {children}
      </aside>
    </div>
  );
}

export function PanelTitle({ number, title, meta }: { number: number; title: string; meta: ReactNode }) {
  return (
    <>
      <h2 className="text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{title}</h2>
      <p className="mt-1 text-sm text-muted">
        #{number} {meta}
      </p>
    </>
  );
}

// The first thing in a panel: what happens next, and the way to go do it.
export function NextStep({ title, url, children }: { title: string; url: string; children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [url]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      // Refused (no permission, or not a secure page): the address bar has it.
    }
  };
  return (
    <section className="mt-4 rounded-lg border border-border bg-bg p-4">
      <h3 className="text-base font-semibold">{title}</h3>
      <div className="mt-1 text-sm space-y-0.5">{children}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="h-9 px-4 inline-flex items-center rounded bg-accent text-on-accent text-sm font-semibold hover:opacity-90"
        >
          Open on GitHub
        </a>
        <button className={BTN} onClick={copy} aria-live="polite">{copied ? "Link copied" : "Copy link"}</button>
      </div>
    </section>
  );
}

// Admin controls sit at the bottom, closed.
export function PanelMore({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="mt-6 border-t border-border pt-3 text-sm">
      <summary className="cursor-pointer text-muted hover:text-fg">{summary}</summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
