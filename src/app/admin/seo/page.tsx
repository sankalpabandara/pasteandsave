import type { Metadata } from "next";
import { Suspense } from "react";
import { getBacklinks } from "@/lib/analytics";
import { agoLabel, dayLabel, whenLabel } from "@/lib/day-range";
import { remember } from "@/lib/remember";
import { getSearchConsoleSummary } from "@/lib/search-console";
import { readAutoReports, readAutopilotState } from "@/lib/seo-autopilot";
import { analyze, type BrainAnalysis } from "@/lib/seo-brain";
import type { CrawledPage } from "@/lib/seo-crawler";
import { readHistory, readLatest } from "@/lib/seo-history";
import { readIndexNowState } from "@/lib/seo-indexnow";
import AdminShell from "../AdminShell";
import { num, pct, plural } from "../format";
import { openPage } from "../load";
import { Empty, Facts, Figures, Panel, State } from "../ui";
import RunCheckButton from "./RunCheckButton";

export const metadata: Metadata = {
  title: "Admin search",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const IMPACT: Record<string, string> = { high: "Important", medium: "Worth doing", low: "Small" };

export default async function SearchPage() {
  const { now, tz } = await openPage();
  // The page check runs on its own every day (seo-autopilot.ts). This page used
  // to run one as well when it was due, and waited for the whole crawl.
  const [report, history, autoReports, autopilot, indexnow, backlinks] = await Promise.all([
    readLatest(),
    readHistory(),
    readAutoReports(),
    readAutopilotState(),
    readIndexNowState(),
    getBacklinks(),
  ]);
  const found = report ? analyze(report, history) : null;
  const last = autoReports.at(-1);
  const withIssues = report?.pages.filter((p) => p.checks.some((c) => c.severity !== "good")) ?? [];
  const overdue = autopilot !== null && now > autopilot.nextDueAt + 3 * 3_600_000;

  return (
    <AdminShell page="search" title="Search" now={now} tz={tz}>
      <Suspense
        fallback={
          <Panel title="Google Search" className="mt-6">
            <Empty>Asking Google.</Empty>
          </Panel>
        }
      >
        <GoogleSearch now={now} />
      </Suspense>

      <Panel
        title="Page check"
        note="Every page of the site is opened and its title, description, headings, structured data, images and speed are checked."
        aside={report ? `Last run ${whenLabel(report.generatedAt, tz, now)}` : undefined}
        className="mt-6"
      >
        {!report || !found ? (
          <Empty>No check has run yet. The first one starts a minute and a half after the site does.</Empty>
        ) : (
          <>
            <p>
              <strong className="font-semibold">{report.score} out of 100</strong> over {plural(report.pageCount, "page")}, with{" "}
              {plural(report.errors, "error")} and {plural(report.warnings, "warning")}. {found.verdict}
            </p>
            <p className="mt-1 text-[var(--a-muted)]">{found.trend.summary}</p>
            <Fixes found={found} />
            {found.categories.some((c) => c.score < 100) && (
              <>
                <h3 className="mt-5 font-semibold">Score by part</h3>
                <div className="mt-2 max-w-sm">
                  <Facts items={found.categories.map((c) => [c.label, `${c.score}`])} />
                </div>
              </>
            )}
            <Keywords found={found} />
            <PageList pages={withIssues} all={report.pages} />
          </>
        )}
        <div className="mt-5">
          <RunCheckButton />
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Daily check and search engine notice">
          <p>
            {autopilot === null ? (
              <State kind="off">Has not run yet</State>
            ) : overdue ? (
              <State kind="watch">Late. It was due {whenLabel(autopilot.nextDueAt, tz, now)}</State>
            ) : (
              <State kind="good">Running every {plural(autopilot.cycleHours, "hour")}</State>
            )}
          </p>
          <div className="mt-3">
            <Facts
              items={[
                ["Last run", autopilot ? whenLabel(autopilot.lastCycleAt, tz, now) : "never"],
                ["Next run", autopilot && !overdue ? whenLabel(autopilot.nextDueAt, tz, now) : "at the next hourly look"],
              ]}
            />
          </div>
          {last && <p className="mt-3 text-[var(--a-soft)]">{last.summary}</p>}
          {last && last.newIssues.length > 0 && <Issues title="New" items={last.newIssues} />}
          {last && last.resolvedIssues.length > 0 && <Issues title="Fixed" items={last.resolvedIssues} />}
          <h3 className="mt-4 font-semibold">IndexNow</h3>
          <p className="mt-1">
            {indexnow ? (
              <State kind={indexnow.lastStatus === "failed" ? "problem" : indexnow.lastStatus === "ok" ? "good" : "off"}>
                {indexnow.lastDetail}
              </State>
            ) : (
              <span className="text-[var(--a-muted)]">Nothing sent yet. The daily check sends the list of pages.</span>
            )}
          </p>
          <p className="mt-1 text-[0.8125rem] text-[var(--a-muted)]">Google does not use IndexNow. It finds pages from the sitemap.</p>
        </Panel>

        <Panel title="Sites that link here" note="Found from visitors who arrived from them, over all the records kept.">
          {backlinks.length === 0 ? (
            <Empty>None yet. One appears as soon as another site sends a visitor.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th className="a-num">Visits</th>
                  <th className="a-num">Last</th>
                </tr>
              </thead>
              <tbody>
                {backlinks.slice(0, 15).map((b) => (
                  <tr key={b.domain}>
                    <td data-wrap>{b.domain}</td>
                    <td className="a-num">{num(b.hits)}</td>
                    <td className="a-num text-[var(--a-muted)]">{dayLabel(b.lastSeen, tz)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </AdminShell>
  );
}

function Issues({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="mt-2">
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-5 text-[var(--a-soft)]">
        {items.slice(0, 5).map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
      {items.length > 5 && <p className="text-[var(--a-muted)]">and {items.length - 5} more</p>}
    </div>
  );
}

function Fixes({ found }: { found: BrainAnalysis }) {
  if (found.actions.length === 0) return null;
  return (
    <>
      <h3 className="mt-5 font-semibold">What to fix, most important first</h3>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        {found.actions.map((a) => (
          <li key={a.title}>
            <span className="font-medium">{a.title}</span>
            <span className="text-[var(--a-muted)]"> ({IMPACT[a.impact]})</span>
            <span className="block text-[var(--a-soft)]">
              {a.detail} On {a.pages.slice(0, 4).join(", ")}
              {a.pages.length > 4 ? ` and ${a.pages.length - 4} more` : ""}.
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Keywords({ found }: { found: BrainAnalysis }) {
  return (
    <>
      <h3 className="mt-5 font-semibold">Main search words in titles and descriptions</h3>
      <p className="mt-1 text-[var(--a-soft)]">
        {found.keywordCoveragePct}% of the tool pages have theirs in both.
      </p>
      {found.keywordGaps.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[0.8125rem] text-[var(--a-soft)]">
            Show {plural(found.keywordGaps.length, "page")} without
          </summary>
          <table className="a-table mt-3">
            <thead>
              <tr>
                <th>Page</th>
                <th>Words</th>
                <th>Missing from</th>
              </tr>
            </thead>
            <tbody>
              {found.keywordGaps.map((g) => (
                <tr key={g.path}>
                  <td data-wrap>{g.path}</td>
                  <td>{g.keyword}</td>
                  <td>{[!g.inTitle && "title", !g.inDescription && "description"].filter(Boolean).join(" and ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

function PageList({ pages, all }: { pages: CrawledPage[]; all: CrawledPage[] }) {
  const slowest = [...all].sort((a, b) => b.loadMs - a.loadMs);
  return (
    <>
      {pages.length > 0 && (
        <>
          <h3 className="mt-5 font-semibold">Pages with something to fix</h3>
          <ul className="mt-2 divide-y divide-[var(--a-line)]">
            {pages.map((p) => (
              <li key={p.path} className="py-2">
                <a href={p.path} className="a-link">
                  {p.path}
                </a>{" "}
                <span className="text-[var(--a-muted)]">scores {p.score}</span>
                <ul className="mt-1 space-y-1">
                  {p.checks
                    .filter((c) => c.severity !== "good")
                    .map((c) => (
                      <li key={c.label}>
                        <State kind={c.severity === "error" ? "problem" : "watch"}>
                          {c.label}. <span className="text-[var(--a-soft)]">{c.detail}</span>
                        </State>
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      <details className="mt-5">
        <summary className="cursor-pointer text-[0.8125rem] text-[var(--a-soft)]">Show all {plural(all.length, "page")}, slowest first</summary>
        <div className="mt-3 max-h-96 overflow-y-auto">
          <table className="a-table">
            <thead>
              <tr>
                <th>Page</th>
                <th className="a-num">Time to load</th>
                <th className="a-num">Score</th>
              </tr>
            </thead>
            <tbody>
              {slowest.map((p) => (
                <tr key={p.path}>
                  <td data-wrap>
                    <a href={p.path} className="a-link">
                      {p.path}
                    </a>
                  </td>
                  <td className="a-num">{num(p.loadMs)} ms</td>
                  <td className="a-num">{p.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

const moved = (now: number, before: number) => {
  if (before === 0) return "none in the 28 days before";
  const by = Math.round(((now - before) / before) * 100);
  return by === 0 ? "the same as the 28 days before" : `${by > 0 ? "up" : "down"} ${num(Math.abs(by))}% on the 28 days before`;
};

async function GoogleSearch({ now }: { now: number }) {
  const { value: gsc, at } = await remember("gsc", getSearchConsoleSummary, (r) => r.status === "ok");
  if (gsc.status === "error") {
    return (
      <Panel title="Google Search" className="mt-6">
        <State kind="watch">
          Google did not give the figures: {gsc.message} It is asked again in a minute. If this stays, check GSC_SITE_URL and
          that the service account is still a user of the property.
        </State>
      </Panel>
    );
  }
  if (gsc.status === "unconfigured") {
    return (
      <Panel title="Google Search" className="mt-6">
        <p>Not connected on this server. It shows the words people searched when Google showed the site.</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[var(--a-soft)]">
          <li>Verify the domain in Google Search Console.</li>
          <li>Add the service account&apos;s email as a user of the property.</li>
          <li>Set GSC_SITE_URL on the server, next to the service account key.</li>
        </ol>
      </Panel>
    );
  }
  const d = gsc.data;
  return (
    <section aria-labelledby="google" className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="google" className="text-[0.9375rem] font-semibold">
          Google Search, 28 days
        </h2>
        <p className="text-[0.8125rem] text-[var(--a-muted)]">Google runs two days behind. Asked {agoLabel(at, now)}</p>
      </div>
      <div className="mt-3">
        <Figures
          items={[
            { label: "Clicks", value: num(d.totalClicks), note: moved(d.totalClicks, d.before.clicks) },
            { label: "Times shown", value: num(d.totalImpressions), note: moved(d.totalImpressions, d.before.impressions) },
            {
              label: "Clicked when shown",
              value: d.totalImpressions ? `${((d.totalClicks / d.totalImpressions) * 100).toFixed(1)}%` : "0%",
              note: d.before.impressions
                ? `${((d.before.clicks / d.before.impressions) * 100).toFixed(1)}% in the 28 days before`
                : "nothing to compare with",
            },
            {
              label: "Average position",
              value: d.avgPosition.toFixed(1),
              note: d.before.position ? `${d.before.position.toFixed(1)} in the 28 days before` : "nothing to compare with",
            },
          ]}
        />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Searches that bring people">
          <Rows head="Search" rows={d.topQueries.map((q) => ({ name: q.query, ...q }))} />
        </Panel>
        <div className="grid min-w-0 content-start gap-6">
          <Panel title="Almost on the first page" note="Shown often from position 8 to 20. A better page for these gains the most clicks.">
            <Rows head="Search" rows={d.nearly.map((q) => ({ name: q.query, ...q }))} />
          </Panel>
          <Panel title="Pages that bring people">
            <Rows head="Page" rows={d.topPages.map((p) => ({ name: p.path, ...p }))} />
          </Panel>
        </div>
      </div>
    </section>
  );
}

function Rows({ head, rows }: { head: string; rows: { name: string; clicks: number; impressions: number; position: number }[] }) {
  if (rows.length === 0) return <Empty>None yet.</Empty>;
  return (
    <table className="a-table">
      <thead>
        <tr>
          <th>{head}</th>
          <th className="a-num">Clicks</th>
          <th className="a-num">Shown</th>
          <th className="a-num a-wide">Clicked</th>
          <th className="a-num">Position</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <td data-wrap>{r.name}</td>
            <td className="a-num">{num(r.clicks)}</td>
            <td className="a-num">{num(r.impressions)}</td>
            <td className="a-num a-wide">{pct(r.clicks, r.impressions, "")}</td>
            <td className="a-num">{r.position.toFixed(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
