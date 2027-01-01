import Link from "next/link";
import type { ReactNode } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import { RANGE_DAYS, clockTime, type RangeDays } from "@/lib/day-range";
import LiveBar from "./LiveBar";
import SignOut from "./SignOut";
import "./admin.css";

/** The panel's pages, in the order of the tabs. dated: takes ?range=. */
const PAGES = [
  { key: "overview", href: "/admin", label: "Overview", dated: true },
  { key: "connections", href: "/admin/connections", label: "Connections", dated: true },
  { key: "failures", href: "/admin/failures", label: "Failures", dated: true },
  { key: "search", href: "/admin/seo", label: "Search", dated: false },
  { key: "reach", href: "/admin/reach", label: "AI reach", dated: false },
  { key: "campaign", href: "/admin/campaign", label: "Campaign", dated: true },
  { key: "ads", href: "/admin/ads", label: "Ads", dated: false },
] as const;

export type AdminPage = (typeof PAGES)[number]["key"];

const RANGE_LABEL: Record<RangeDays, string> = { 1: "Today", 7: "7 days", 28: "28 days", 90: "90 days" };

/** The frame every admin page sits in: tabs, title, period and freshness. */
export default function AdminShell({
  page,
  title,
  now,
  tz,
  range,
  live = true,
  counted = "Visits are counted without cookies, IP addresses or personal data.",
  children,
}: {
  page: AdminPage;
  title: string;
  now: number;
  tz: string;
  /** The chosen period, on the pages that have one. */
  range?: RangeDays;
  /** Off where a refresh would only get in the way. */
  live?: boolean;
  /** How the page's figures are counted, for the last line. */
  counted?: string;
  children: ReactNode;
}) {
  const here = PAGES.find((p) => p.key === page)!;
  const suffix = range ? `?range=${range}d` : "";
  return (
    <div className="admin">
      <header className="border-b border-[var(--a-line)] bg-[var(--a-surface)]">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 pt-3 sm:px-6">
          <p className="font-semibold">
            <Link href="/">PasteAndSave</Link> <span className="font-normal text-[var(--a-muted)]">admin</span>
          </p>
          <div className="flex items-center gap-4">
            <ThemeToggle />
            <SignOut />
          </div>
        </div>
        <nav aria-label="Admin pages" className="a-scroll mx-auto w-full max-w-6xl px-4 sm:px-6">
          <ul className="flex min-w-max justify-between gap-x-4 sm:justify-start sm:gap-x-7">
            {PAGES.map((p) => (
              <li key={p.key}>
                <Link
                  href={p.dated ? `${p.href}${suffix}` : p.href}
                  prefetch={false}
                  aria-current={p.key === page ? "page" : undefined}
                  className={`flex min-h-11 items-center border-b-2 text-[0.8125rem] sm:text-sm ${
                    p.key === page
                      ? "border-[var(--a-accent)] font-semibold"
                      : "border-transparent text-[var(--a-soft)] hover:border-[var(--a-line)]"
                  }`}
                >
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {live && <LiveBar generatedAt={now} clock={clockTime(now, tz)} />}
        </div>
        {range && (
          <nav aria-label="Period" className="mt-3 flex gap-x-5 border-b border-[var(--a-line)]">
            {RANGE_DAYS.map((d) => (
              <Link
                key={d}
                href={`${here.href}?range=${d}d`}
                prefetch={false}
                scroll={false}
                aria-current={d === range ? "true" : undefined}
                className={`-mb-px flex min-h-10 items-center border-b-2 ${
                  d === range
                    ? "border-[var(--a-ink)] font-semibold"
                    : "border-transparent text-[var(--a-soft)] hover:border-[var(--a-muted)]"
                }`}
              >
                {RANGE_LABEL[d]}
              </Link>
            ))}
          </nav>
        )}
        {children}
        <p className="mt-10 text-[0.8125rem] text-[var(--a-muted)]">
          Days and times are in your time zone, {tz.replace(/_/g, " ")}. {counted}
        </p>
      </main>
    </div>
  );
}
