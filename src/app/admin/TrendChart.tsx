"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export type TrendPoint = {
  /** Under the axis: "9 PM", "Dec 24". */
  label: string;
  /** In the readout: "Thu, Dec 24" */
  title: string;
  visits: number;
  downloads: number;
  /** An hour or day that has not begun yet. */
  ahead: boolean;
};

const SERIES = [
  { key: "visits", name: "Visits", color: "var(--a-one)" },
  { key: "downloads", name: "Downloads started", color: "var(--a-two)" },
] as const;

const W = 1000;
const H = 200;

/** A round number at or above the largest value, that splits into four. */
function ceiling(max: number): number {
  const step = Math.max(1, max) / 4;
  const pow = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 2.5, 5, 10].map((n) => n * pow).find((n) => n >= step && Number.isInteger(n)) ?? Math.ceil(step);
  return nice * 4;
}

export default function TrendChart({ points }: { points: TrendPoint[] }) {
  const [at, setAt] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const known = points.filter((p) => !p.ahead);
  const last = known.length - 1;
  const top = ceiling(Math.max(...known.map((p) => Math.max(p.visits, p.downloads)), 1));
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * 100 : 50);
  const y = (n: number) => 100 - (n / top) * 100;
  const every = points.length === 24 ? 6 : points.length > 60 ? 15 : points.length > 7 ? 7 : 1;

  function follow(e: PointerEvent) {
    const box = plot.current!.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * (points.length - 1));
    setAt(Math.min(last, Math.max(0, i)));
  }
  function step(e: KeyboardEvent) {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === "Escape") setAt(null);
    if (!move) return;
    e.preventDefault();
    setAt((i) => Math.min(last, Math.max(0, (i ?? last + (move > 0 ? 0 : 1)) + move)));
  }

  // A refresh can bring fewer points than the one being pointed at.
  const chosen = at !== null && at <= last ? known[at]! : null;
  const chosenX = chosen ? x(at!) : 0;

  return (
    <div>
      <ul className="flex flex-wrap gap-x-6 gap-y-1">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-4" style={{ background: s.color }} />
            <span>{s.name}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex gap-2">
        <div aria-hidden className="relative h-[200px] w-9 shrink-0 text-right text-xs tabular-nums text-[var(--a-muted)]">
          {[0, 0.5, 1].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - f * 100}%` }}>
              {(top * f).toLocaleString("en-US")}
            </span>
          ))}
        </div>
        <div
          ref={plot}
          role="group"
          tabIndex={0}
          aria-label="Visits and downloads over the period. Use the left and right arrow keys to read each point. The same figures are in the table below."
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={step}
          className="relative h-[200px] min-w-0 flex-1 touch-pan-y"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <span
              key={f}
              aria-hidden
              className="absolute inset-x-0 border-t border-[var(--a-line)]"
              style={{ top: `${100 - f * 100}%` }}
            />
          ))}
          <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {SERIES.map((s) => (
              <polyline
                key={s.key}
                points={known.map((p, i) => `${(x(i) / 100) * W},${(y(p[s.key]) / 100) * H}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {(chosen ? [at!] : [last]).filter((i) => i >= 0).map((i) =>
            SERIES.map((s) => (
              <span
                key={s.key}
                aria-hidden
                className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--a-surface)]"
                style={{ left: `${x(i)}%`, top: `${y(known[i]![s.key])}%`, background: s.color }}
              />
            )),
          )}
          {chosen && (
            <>
              <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-[var(--a-muted)]" style={{ left: `${chosenX}%` }} />
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 w-max rounded border border-[var(--a-line)] bg-[var(--a-surface)] px-3 py-2 shadow-sm"
                style={chosenX > 50 ? { right: `calc(${100 - chosenX}% + 10px)` } : { left: `calc(${chosenX}% + 10px)` }}
              >
                <p className="text-[0.8125rem] text-[var(--a-muted)]">{chosen.title}</p>
                {SERIES.map((s) => (
                  <p key={s.key} className="flex items-center gap-2">
                    <span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} />
                    <strong className="font-semibold tabular-nums">{chosen[s.key].toLocaleString("en-US")}</strong>
                    <span className="text-[var(--a-soft)]">{s.name.toLowerCase()}</span>
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div aria-hidden className="relative ml-11 mt-2 h-4 text-xs text-[var(--a-muted)]">
        {points.map((p, i) => {
          const fromEnd = points.length === 24 ? i : points.length - 1 - i;
          if (fromEnd % every !== 0) return null;
          const edge = i === 0 ? "" : i === points.length - 1 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span key={p.title} className={`absolute whitespace-nowrap ${edge}`} style={{ left: `${x(i)}%` }}>
              {p.label}
            </span>
          );
        })}
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-[0.8125rem] text-[var(--a-soft)]">Show as a table</summary>
        <div className="mt-3 max-h-80 overflow-y-auto">
          <table className="a-table">
            <thead>
              <tr>
                <th>{points.length === 24 ? "Hour" : "Day"}</th>
                {SERIES.map((s) => (
                  <th key={s.key} className="a-num">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...known].reverse().map((p) => (
                <tr key={p.title}>
                  <td>{p.title}</td>
                  {SERIES.map((s) => (
                    <td key={s.key} className="a-num">
                      {p[s.key].toLocaleString("en-US")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
