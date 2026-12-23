// View state that lives in the URL (so a filtered view can be bookmarked) and
// optionally in localStorage. Each view owns its own keys.
//
// Changing a filter replaces the current history entry. Switching views and
// opening a side panel push one, so Back undoes them. A pushed URL is built
// from scratch (navigateUrl), so one view's keys never leak into another's.

import { useEffect, useState } from "react";

export function readPref(key: string): string | null {
  try {
    // Keys were "prdesk.*" before the rename.
    return localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^desk\./, "prdesk."));
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

// Kept so a popstate can tell "only the panel changed" from a real move.
let current = "";
const withoutPanel = (search: string) => {
  const q = new URLSearchParams(search);
  for (const k of PANEL_KEYS) q.delete(k);
  q.sort();
  return q.toString();
};

// The side panel's keys: ?pr=123, ?issue=45, ?discussion=6, ?person=login.
export const PANEL_KEYS = ["pr", "issue", "discussion", "person"] as const;
export type PanelKey = (typeof PANEL_KEYS)[number];

// How many panels deep this entry is; closing goes back that many entries.
export const panelDepth = (): number => (window.history.state as { panel?: number } | null)?.panel ?? 0;

function write(mode: "push" | "replace", q: URLSearchParams, state: unknown) {
  const qs = q.toString();
  const url = qs ? `?${qs}` : window.location.pathname;
  if (mode === "push") window.history.pushState(state, "", url);
  else window.history.replaceState(state, "", url);
  current = withoutPanel(window.location.search);
}

export function setQuery(key: string, value: string | null) {
  const q = new URLSearchParams(window.location.search);
  if ((q.get(key) ?? null) === (value || null)) return;
  if (value) q.set(key, value);
  else q.delete(key);
  write("replace", q, window.history.state);
}

export function readQuery(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key);
}

// The URL of a view: the shared filters plus that view's own keys.
export function viewUrl(view: string, params: Record<string, string> = {}): string {
  const now = new URLSearchParams(window.location.search);
  const q = new URLSearchParams();
  for (const k of ["group", "repo"]) if (now.get(k)) q.set(k, now.get(k)!);
  q.set("view", view);
  for (const [k, v] of Object.entries(params)) q.set(k, v);
  return `?${q}`;
}

export function pushUrl(url: string) {
  write("push", new URLSearchParams(url), null);
}

// The current URL with one panel open (or none).
export function panelUrl(key: PanelKey, value: string): string {
  const q = new URLSearchParams(window.location.search);
  for (const k of PANEL_KEYS) q.delete(k);
  q.set(key, value);
  return `?${q}`;
}

export function openPanelUrl(key: PanelKey, value: string, mode: "push" | "replace") {
  const depth = panelDepth() + (mode === "push" ? 1 : 0);
  write(mode, new URLSearchParams(panelUrl(key, value)), { panel: depth });
}

export function dropPanelUrl() {
  const q = new URLSearchParams(window.location.search);
  for (const k of PANEL_KEYS) q.delete(k);
  write("replace", q, null);
}

// Back and Forward. `moved` is false when only the side panel changed, so the
// view under it can stay as it is.
export function onPopState(fn: (moved: boolean) => void): () => void {
  current = withoutPanel(window.location.search);
  const handler = () => {
    const next = withoutPanel(window.location.search);
    const moved = next !== current;
    current = next;
    fn(moved);
  };
  window.addEventListener("popstate", handler);
  return () => window.removeEventListener("popstate", handler);
}

// True for a plain left click: anything else (new tab, download) is left to
// the browser, which is why rows and tabs are real links.
export const plainClick = (e: React.MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

type Options = {
  valid?: (v: string) => boolean;
  // Also remember the value in localStorage under this key.
  pref?: string;
};

export function useUrlState(key: string, fallback: string, opts: Options = {}): [string, (v: string) => void] {
  const ok = (v: string | null): v is string => v != null && v !== "" && (!opts.valid || opts.valid(v));
  const [value, setValue] = useState(() => {
    const fromUrl = readQuery(key);
    if (ok(fromUrl)) return fromUrl;
    const fromPref = opts.pref ? readPref(opts.pref) : null;
    return ok(fromPref) ? fromPref : fallback;
  });
  useEffect(() => {
    setQuery(key, value === fallback ? null : value);
  }, [key, value, fallback]);
  const set = (v: string) => {
    setValue(v);
    if (opts.pref) writePref(opts.pref, v);
  };
  return [value, set];
}
