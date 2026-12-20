// View state that lives in the URL (so a filtered view can be bookmarked) and
// optionally in localStorage. Each view owns its own keys: a key is written
// while its view is shown and removed when the view goes away, so leaving a
// view also resets its filters.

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

export function setQuery(key: string, value: string | null) {
  const q = new URLSearchParams(window.location.search);
  if (value) q.set(key, value);
  else q.delete(key);
  const qs = q.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

export function readQuery(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key);
}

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
  useEffect(() => () => setQuery(key, null), [key]);
  const set = (v: string) => {
    setValue(v);
    if (opts.pref) writePref(opts.pref, v);
  };
  return [value, set];
}
