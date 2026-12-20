import { useEffect, type ReactNode } from "react";

// The right-hand panel used for a PR (Drawer) and a person (PersonDrawer):
// dimmed backdrop, Escape or a backdrop click closes it.
export function SidePanel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={label}>
      <button aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="relative h-full w-full max-w-[460px] bg-panel border-l border-border overflow-y-auto p-5">{children}</aside>
    </div>
  );
}
