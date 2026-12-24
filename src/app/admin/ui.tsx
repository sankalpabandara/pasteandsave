import type { ReactNode } from "react";
import type { RangeDays } from "@/lib/day-range";
import { num } from "./format";

/** A titled block. note says what the figures are, in one line. */
export function Panel({
  title,
  note,
  aside,
  className = "",
  children,
}: {
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`a-panel p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        {aside && <div className="text-[0.8125rem] text-[var(--a-muted)]">{aside}</div>}
      </div>
      {note && <p className="mt-1 max-w-[70ch] text-[0.8125rem] text-[var(--a-muted)]">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[var(--a-muted)]">{children}</p>;
}

/** How a count moved against the same stretch before it. */
export function change(now: number, before: number, days: RangeDays, comparable: boolean): string {
  if (!comparable) return "no earlier figures to compare with";
  const prior = days === 1 ? "yesterday by this time" : `the ${days} days before`;
  if (before === 0) return now === 0 ? `none ${days === 1 ? "" : "in "}${prior} either` : `none ${days === 1 ? "" : "in "}${prior}`;
  const by = Math.round(((now - before) / before) * 100);
  if (by === 0) return `the same as ${prior}`;
  return `${by > 0 ? "up" : "down"} ${num(Math.abs(by))}% on ${prior}`;
}

/** The headline numbers, in one row split by lines rather than five cards. */
export function Figures({ items }: { items: { label: string; value: string; note: ReactNode }[] }) {
  return (
    <dl className="a-panel grid grid-cols-2 gap-px overflow-hidden bg-[var(--a-line)] lg:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ "--n": items.length } as React.CSSProperties}>
      {items.map((f, i) => (
        <div
          key={f.label}
          className={`bg-[var(--a-surface)] p-4 ${i === items.length - 1 && items.length % 2 ? "col-span-2 lg:col-span-1" : ""}`}
        >
          <dt className="text-[0.8125rem] text-[var(--a-muted)]">{f.label}</dt>
          <dd>
            <span className="mt-0.5 block text-2xl font-semibold tracking-tight">{f.value}</span>
            <span className="mt-0.5 block text-[0.8125rem] text-[var(--a-muted)]">{f.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A share of the largest value, drawn under a row's name. */
export function Bar({ part, whole }: { part: number; whole: number }) {
  const width = whole > 0 ? Math.max(1, (part / whole) * 100) : 0;
  return (
    <span aria-hidden className="mt-1.5 block h-1 rounded-sm bg-[var(--a-track)]">
      <span className="block h-1 rounded-sm bg-[var(--a-one)]" style={{ width: `${part > 0 ? width : 0}%` }} />
    </span>
  );
}

/** A state, as a mark with a different shape for each and the word beside it. */
export function State({ kind, children }: { kind: "good" | "watch" | "problem" | "off"; children: ReactNode }) {
  const mark = {
    good: <circle cx="5" cy="5" r="4" fill="var(--a-one)" />,
    watch: <path d="M5 .8 9.6 9.2H.4Z" fill="var(--a-watch)" />,
    problem: <path d="M1.2 1.2l7.6 7.6M8.8 1.2 1.2 8.8" stroke="var(--a-problem)" strokeWidth="2.2" />,
    off: <circle cx="5" cy="5" r="3.4" fill="none" stroke="var(--a-muted)" strokeWidth="1.4" />,
  }[kind];
  return (
    <span className="inline-flex items-baseline gap-2">
      <svg viewBox="0 0 10 10" aria-hidden className="h-2.5 w-2.5 shrink-0 translate-y-px">
        {mark}
      </svg>
      <span>{children}</span>
    </span>
  );
}

/** Pairs of a name and a value, one to a line. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl>
      {items.map(([name, value], i) => (
        <div key={name} className={`flex justify-between gap-4 py-2 ${i ? "border-t border-[var(--a-line)]" : "pt-0"}`}>
          <dt className="text-[var(--a-soft)]">{name}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
