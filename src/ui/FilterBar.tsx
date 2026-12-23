// The one filter row above a list: chips with counts, then whatever sits at
// the end (search). On a phone the chips scroll sideways.

import { useState, type ReactNode } from "react";

export const FIELD = "h-9 px-3 rounded border border-border bg-panel text-sm";

export function FilterBar<K extends string>({
  label,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  options: { key: K; label: string; count: number }[];
  value: K;
  onChange: (k: K) => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-6">
      <div className="flex sm:flex-wrap gap-1.5 -mx-4 px-4 py-0.5 sm:mx-0 sm:px-0 max-w-[100vw] sm:max-w-full overflow-x-auto sm:overflow-visible no-scrollbar" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            aria-pressed={value === o.key}
            className={`shrink-0 h-9 px-3 rounded-full border text-[13px] whitespace-nowrap ${
              value === o.key ? "bg-fg text-bg border-fg" : "bg-panel border-border hover:border-muted"
            }`}
          >
            {o.label} <span className="opacity-70 tabular-nums">{o.count}</span>
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label}
      // 16px on phones, or iOS zooms the page in on focus.
      className={`${FIELD} text-base sm:text-sm w-full sm:w-56 sm:ml-auto`}
    />
  );
}

const STEP = 50;

// A titled part of a list. It opens with `shown` rows (0 = closed) and grows
// 50 at a time, so a long section doesn't push the next one out of reach.
export function ListSection<T>({
  title,
  items,
  shown,
  head,
  row,
}: {
  title: string;
  items: T[];
  shown: number;
  head: [string, string, string];
  row: (item: T) => ReactNode;
}) {
  const [n, setN] = useState(shown);
  // Don't hide one or two rows behind a button.
  const count = n > 0 && items.length <= n + 2 ? items.length : Math.min(n, items.length);
  const left = items.length - count;
  const more = "text-sm text-accent hover:underline py-2";
  return (
    <section className="mb-7">
      <h2 className="mb-2 text-[15px] font-semibold">
        {title} <span className="ml-1 text-sm font-normal text-muted tabular-nums">{items.length}</span>
      </h2>
      {count > 0 && (
        <table className="block md:table w-full md:table-fixed text-sm bg-panel border border-border rounded-lg overflow-hidden md:border-separate md:border-spacing-0">
          {/* Off-screen, not display:none, on a phone: the rows stack, and the names still get read out. */}
          <thead className="sr-only md:not-sr-only md:table-header-group text-xs text-muted">
            <tr className="md:[&>th]:border-b [&>th]:border-border [&>th]:text-left [&>th]:font-normal [&>th]:px-4 [&>th]:py-2">
              <th scope="col" className="md:w-[56%]">{head[0]}</th>
              <th scope="col" className="md:w-[26%]">{head[1]}</th>
              <th scope="col" className="md:w-[18%]">{head[2]}</th>
            </tr>
          </thead>
          <tbody className="block md:table-row-group">{items.slice(0, count).map(row)}</tbody>
        </table>
      )}
      <div className="flex gap-5">
        {left > 0 && (
          <button className={more} onClick={() => setN(count + (count ? STEP : 25))}>
            {count === 0 ? `Show ${left > 25 ? `25 of ${left}` : `these ${left}`}` : left > STEP ? `Show ${STEP} more of ${left}` : `Show ${left} more`}
          </button>
        )}
        {count > 0 && n > shown && (
          <button className={more} onClick={() => setN(shown)}>
            Show less
          </button>
        )}
      </div>
    </section>
  );
}

// One row: three cells on a wide screen, stacked on a phone. The title link
// covers the row (PanelLink row).
export function ListRow({ main, status, time }: { main: ReactNode; status: ReactNode; time: ReactNode }) {
  const cell = "block md:table-cell align-top md:px-4 md:py-3 md:border-b border-border md:group-last:border-b-0";
  return (
    <tr className="group relative block md:table-row px-4 py-3 md:p-0 border-b md:border-b-0 border-border last:border-b-0 hover:bg-bg">
      <th scope="row" className={`${cell} text-left font-normal`}>{main}</th>
      <td className={`${cell} mt-1.5 md:mt-0`}>{status}</td>
      <td className={`${cell} mt-1.5 md:mt-0`}>{time}</td>
    </tr>
  );
}

export function EmptyList({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-border bg-panel px-5 py-10 text-center text-sm text-muted">{children}</p>;
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl sm:text-[28px] leading-tight font-semibold tracking-tight [text-wrap:balance]">{title}</h1>
      {children && <p className="mt-1.5 text-sm text-muted">{children}</p>}
    </div>
  );
}
