// Real links for things the page opens itself, so a new tab, "copy link" and
// the keyboard all work; a plain click stays in the page.

import type { ReactNode } from "react";
import { useDesk, type Panel, type View } from "./desk";
import { plainClick, viewUrl } from "./url";

// A list row's title. With `row`, the click area covers the whole row: the
// row must be `relative`.
export function PanelLink({
  panel,
  list,
  row = false,
  className = "",
  children,
}: {
  panel: NonNullable<Panel>;
  list?: string[];
  row?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { open, hrefFor } = useDesk();
  return (
    <a
      href={hrefFor(panel)}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        open(panel, list);
      }}
      className={`${row ? "after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent focus-visible:outline-none" : ""} ${className}`}
    >
      {children}
    </a>
  );
}

export function ViewLink({
  view,
  params,
  current = false,
  className = "",
  children,
}: {
  view: View;
  params?: Record<string, string>;
  current?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { go } = useDesk();
  return (
    <a
      href={viewUrl(view, params)}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        go(view, params);
      }}
      className={className}
    >
      {children}
    </a>
  );
}
