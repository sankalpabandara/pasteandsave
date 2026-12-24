import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { alertsFor } from "@/lib/admin-alerts";
import { connectionBytesSince, movedBytes, platformOf, type AdminStats } from "@/lib/admin-stats";
import type { AnalyticsEvent } from "@/lib/analytics";
import { agoLabel, clockTime, dayLabel, hourLabel, weekdayLabel, whenLabel, type RangeDays } from "@/lib/day-range";
import { isOurs, reasonOf } from "@/lib/failure-reasons";
import { getGaSummary } from "@/lib/ga-data";
import { serviceAccountError } from "@/lib/google-auth";
import { PROXY_DAILY_MB, budgetDayStart } from "@/lib/proxy-budget";
import { poolReport } from "@/lib/proxy-pool";
import { remember } from "@/lib/remember";
import { readLatest } from "@/lib/seo-history";
import { serverStatus, type ServerStatus } from "@/lib/server-status";
import { readBotStatus } from "@/lib/sticker-codes";
import AdminShell from "./AdminShell";
import TrendChart from "./TrendChart";
import { ROUTE_NAMES, duration, num, pct, plural, size } from "./format";
import { openDatedPage } from "./load";
import { Bar, Empty, Facts, Figures, Panel, State, change } from "./ui";

export const metadata: Metadata = {
  title: "Admin overview",
  robots: { index: false, follow: false },
};

// Always render fresh; never cache the dashboard.
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function OverviewPage({ searchParams }: Props) {
  const { now, tz, range, events, stats } = await openDatedPage(searchParams);
  const [server, seo] = await Promise.all([serverStatus(), readLatest()]);
  const alerts = alertsFor({
    now,
    events,
    isOurs,
    platformOf,
    pool: poolReport(now),
    server,
    cap: PROXY_DAILY_MB
      ? { capMb: PROXY_DAILY_MB, usedMb: connectionBytesSince(events, budgetDayStart(now)) / 1024 / 1024 }
      : null,
    // The bot runs beside the site on the server, never on Windows.
    stickerBot: process.platform === "win32" ? null : readBotStatus() !== null,
    seo: seo ? { errors: seo.errors, at: seo.generatedAt } : null,
  });

  const comparable = stats.dataFrom !== null && stats.dataFrom <= stats.period.previous.start;
  const { now: n, before: b } = stats;
  const ended = n.finished + n.failed;

  return (
    <AdminShell page="overview" title="Overview" now={now} tz={tz} range={range}>
      <section aria-labelledby="attention" className="mt-6">
        <h2 id="attention" className="text-[0.9375rem] font-semibold">
          Needs attention
        </h2>
        {alerts.length === 0 ? (
          <p className="mt-2 text-[var(--a-soft)]">Nothing right now.</p>
        ) : (
          <ul className="a-panel mt-2 divide-y divide-[var(--a-line)]">
            {alerts.map((a) => (
              <li key={a.title} className="px-4 py-3">
                <p className="font-semibold">
                  <State kind={a.level}>{a.title}</State>
                </p>
                <p className="mt-0.5 pl-[1.125rem] text-[var(--a-soft)]">
                  {a.text}{" "}
                  {a.href && (
                    <Link href={a.href} prefetch={false} className="a-link whitespace-nowrap">
                      {a.link}
                    </Link>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-6">
        <Figures
          items={[
            { label: "Visits", value: num(n.pageviews), note: change(n.pageviews, b.pageviews, range, comparable) },
            { label: "Links checked", value: num(n.lookups), note: change(n.lookups, b.lookups, range, comparable) },
            {
              label: "Links that worked",
              value: pct(n.lookupsOk, n.lookups, "0%"),
              note:
                comparable && b.lookups > 0
                  ? `${pct(b.lookupsOk, b.lookups)} ${range === 1 ? "yesterday by this time" : `in the ${range} days before`}`
                  : `${num(n.lookupsOk)} of ${num(n.lookups)}`,
            },
            { label: "Downloads started", value: num(n.started), note: change(n.started, b.started, range, comparable) },
            {
              label: "Downloads finished",
              value: ended > 0 ? pct(n.finished, ended) : "Not yet known",
              note: ended > 0 ? `${num(n.finished)} of ${num(ended)}${n.bytes > 0 ? `, ${size(n.bytes)} moved` : ""}` : "counted from the next download on",
            },
          ]}
        />
        <DataNotes stats={stats} tz={tz} now={now} />
      </div>

      <Panel title={range === 1 ? "Today by the hour" : "Day by day"} className="mt-6">
        <TrendChart
          points={stats.buckets.map((p) => ({
            label: range === 1 ? hourLabel(p.start, tz) : dayLabel(p.start, tz),
            title:
              (range === 1 ? `${hourLabel(p.start, tz)} to ${hourLabel(p.end, tz)}` : weekdayLabel(p.start, tz)) +
              (p.start <= now && p.end > now ? ", so far" : ""),
            visits: p.pageviews,
            downloads: p.started,
            ahead: p.start > now,
          }))}
        />
      </Panel>

      <Platforms stats={stats} />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Where visits come from">
          {n.pageviews === 0 ? (
            <Empty>No visits in this period yet.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th className="a-num">Visits</th>
                  <th className="a-num">Share</th>
                </tr>
              </thead>
              <tbody>
                {stats.sources
                  .filter((s) => s.count > 0)
                  .map((s) => (
                    <tr key={s.kind}>
                      <td data-wrap>
                        {s.kind}
                        {s.top.length > 0 && (
                          <span className="block text-[0.8125rem] text-[var(--a-muted)]">
                            {s.top.map((t) => `${t.host} ${num(t.count)}`).join(", ")}
                          </span>
                        )}
                      </td>
                      <td className="a-num">{num(s.count)}</td>
                      <td className="a-num">{pct(s.count, n.pageviews)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Most visited pages">
          {stats.pages.length === 0 ? (
            <Empty>No visits in this period yet.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Page</th>
                  <th className="a-num">Visits</th>
                  <th className="a-num">Before</th>
                </tr>
              </thead>
              <tbody>
                {stats.pages.slice(0, 10).map((p) => (
                  <tr key={p.path}>
                    <td data-wrap>{p.path}</td>
                    <td className="a-num">{num(p.count)}</td>
                    <td className="a-num text-[var(--a-muted)]">{comparable ? num(p.before) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Suspense
          key={range}
          fallback={
            <Panel title="Google Analytics">
              <Empty>Asking Google.</Empty>
            </Panel>
          }
        >
          <GoogleAnalytics range={range} now={now} />
        </Suspense>
        <Server server={server} tz={tz} now={now} />
      </div>

      <Recent events={stats.recent} tz={tz} now={now} />

      <Panel
        title="Trustpilot prompt"
        note="Shown after a visitor's first download. Opened means the review page was opened, not that a review was written."
        aside={
          <a href="https://www.trustpilot.com/review/pasteandsave.com" target="_blank" rel="noopener noreferrer" className="a-link">
            Read the reviews
          </a>
        }
        className="mt-6"
      >
        <Facts
          items={[
            ["Shown", num(stats.review.shown)],
            ["Review page opened", num(stats.review.opened)],
            ["Closed", num(stats.review.closed)],
          ]}
        />
      </Panel>

      <p className="mt-6">
        <a href={`/api/admin/export?range=${range}d`} className="a-link">
          Save these days as a spreadsheet file (CSV)
        </a>
      </p>
    </AdminShell>
  );
}

/** What the figures leave out, said only when it matters for this period. */
function DataNotes({ stats, tz, now }: { stats: AdminStats; tz: string; now: number }) {
  const notes: string[] = [];
  if (stats.dataFrom !== null && stats.dataFrom > stats.period.since) {
    notes.push(`Records start on ${dayLabel(stats.dataFrom, tz)}, so this period is not complete.`);
  }
  if (stats.resultsFrom !== null && stats.resultsFrom > stats.period.since) {
    notes.push(
      `Finished downloads and data are counted since ${whenLabel(stats.resultsFrom, tz, now)}. Before that only the start of a download was recorded.`,
    );
  }
  const open = stats.startedSinceResults - stats.now.finished - stats.now.failed;
  if (stats.resultsFrom !== null && open > 0) {
    notes.push(`${plural(open, "download")} with no ending recorded: still running, or cut off when the site restarted.`);
  }
  if (notes.length === 0) return null;
  return <p className="mt-2 max-w-[90ch] text-[0.8125rem] text-[var(--a-muted)]">{notes.join(" ")}</p>;
}

function Platforms({ stats }: { stats: AdminStats }) {
  // Every address anybody pasted is in here. The ones nothing has ever come
  // from are on the Failures page, and would only bury the platforms.
  const working = stats.platforms.filter((p) => p.lookupsOk > 0 || p.started > 0);
  const others = stats.platforms.length - working.length;
  const most = Math.max(...working.map((p) => p.lookups), 1);
  const measured = stats.resultsFrom !== null;
  const table = (rows: AdminStats["platforms"]) => (
    <table className="a-table">
      <thead>
        <tr>
          <th className="w-[34%]">Platform</th>
          <th className="a-num">Links checked</th>
          <th className="a-num">Worked</th>
          <th className="a-num a-wide">Failed on our side</th>
          <th className="a-num">Downloads</th>
          {measured && <th className="a-num a-wide">Finished</th>}
          {measured && <th className="a-num a-wide">Data</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.name}>
            <td data-wrap>
              {p.name}
              <Bar part={p.lookups} whole={most} />
            </td>
            <td className="a-num">{num(p.lookups)}</td>
            <td className="a-num">{pct(p.lookupsOk, p.lookups, "")}</td>
            <td className="a-num a-wide">{p.ours ? num(p.ours) : ""}</td>
            <td className="a-num">{num(p.started)}</td>
            {measured && (
              <td className="a-num a-wide">{p.finished + p.failed ? `${num(p.finished)} of ${num(p.finished + p.failed)}` : ""}</td>
            )}
            {measured && <td className="a-num a-wide">{p.bytes ? size(p.bytes) : ""}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <Panel
      title="Platforms"
      aside={stats.now.started > 0 ? `${num(stats.video)} videos and ${num(stats.audio)} MP3s started` : undefined}
      className="mt-6"
    >
      {stats.platforms.length === 0 ? (
        <Empty>No links checked in this period yet.</Empty>
      ) : (
        <>
          {table(working.slice(0, 10))}
          {working.length > 10 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-[0.8125rem] text-[var(--a-soft)]">
                Show {plural(working.length - 10, "more site")}
              </summary>
              <div className="mt-3">{table(working.slice(10))}</div>
            </details>
          )}
          {others > 0 && (
            <p className="mt-3 text-[0.8125rem] text-[var(--a-muted)]">
              Nothing could be read from {plural(others, "other address", "other addresses")} people tried.{" "}
              <Link href={`/admin/failures?range=${stats.period.days}d`} prefetch={false} className="a-link">
                See which
              </Link>
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function Server({ server, tz, now }: { server: ServerStatus; tz: string; now: number }) {
  const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0)} GB`;
  return (
    <Panel title="Server right now">
      <Facts
        items={[
          ["Downloads running", `${server.jobs.active} of ${server.jobs.max} at once`],
          ["Links waiting to be checked", num(server.lookupsWaiting)],
          ["Memory free", `${gb(server.memory.free)} of ${gb(server.memory.total)}`],
          ...(server.disk ? ([["Disk free", `${gb(server.disk.free)} of ${gb(server.disk.total)}`]] as [string, string][]) : []),
          ...(server.loadPerCore !== null
            ? ([["Processor in use", `${Math.min(100, Math.round(server.loadPerCore * 100))}%`]] as [string, string][])
            : []),
          ["yt-dlp version", server.ytdlp ?? "checking"],
          [
            "Version live",
            server.builtAt ? `${server.commit || "unknown"}, built ${whenLabel(server.builtAt, tz, now)}` : server.commit || "unknown",
          ],
          ["Last restart", agoLabel(server.startedAt, now)],
        ]}
      />
    </Panel>
  );
}

async function GoogleAnalytics({ range, now }: { range: RangeDays; now: number }) {
  const { value: ga, at } = await remember(`ga:${range}`, () => getGaSummary(range), (r) => r.status === "ok");
  if (ga.status === "ok") {
    return (
      <Panel
        title="Google Analytics"
        note={range === 1 ? "Today so far, in the property's own time zone." : `The last ${range} days including today.`}
        aside={`Asked ${agoLabel(at, now)}`}
      >
        <Facts
          items={[
            ["Users", num(ga.data.activeUsers)],
            ["Sessions", num(ga.data.sessions)],
            ["Page views", num(ga.data.pageViews)],
          ]}
        />
        <h3 className="mt-4 font-semibold">Countries</h3>
        <div className="mt-2">
          {ga.data.topCountries.length === 0 ? (
            <Empty>None yet.</Empty>
          ) : (
            <Facts items={ga.data.topCountries.map((c) => [c.name, num(c.users)])} />
          )}
        </div>
      </Panel>
    );
  }
  return (
    <Panel title="Google Analytics">
      {ga.status === "error" ? (
        <p>
          <State kind="watch">
            Google did not give the figures: {ga.message} It is asked again in a minute. If this stays, check that the service
            account still has Viewer access to the property.
          </State>
        </p>
      ) : (
        <div className="space-y-2">
          <p>Not connected on this server.</p>
          {serviceAccountError() && <p className="text-[var(--a-soft)]">{serviceAccountError()}</p>}
          <ol className="list-decimal space-y-1 pl-5 text-[var(--a-soft)]">
            <li>In Google Cloud, enable the Google Analytics Data API and create a service account with a JSON key.</li>
            <li>In Google Analytics, under Property access management, add the service account&apos;s email as a Viewer.</li>
            <li>Save the key on the server as ga-key.json in the app&apos;s folder. Keep it there and nowhere else.</li>
          </ol>
        </div>
      )}
    </Panel>
  );
}

function sentence(ev: AnalyticsEvent): { what: string; detail: string; bad?: boolean } {
  const where = ev.site ?? ev.host;
  const site = where ? platformOf(where) : "a link";
  if (ev.type === "pageview") return { what: `Visit to ${ev.path ?? "/"}`, detail: ev.ref ? `from ${ev.ref.replace(/^www\./, "")}` : "" };
  if (ev.type === "lookup") {
    return ev.ok
      ? { what: `Checked a link: ${site}`, detail: "" }
      : { what: `Link did not work: ${site}`, detail: reasonOf(ev.code).label, bad: isOurs(ev.code) };
  }
  if (ev.type === "download") return { what: `Download started: ${site}`, detail: ev.mode === "audio" ? "MP3" : "video" };
  if (ev.type === "result") {
    const way = !ev.route || ev.route === "direct" ? "" : `through ${ROUTE_NAMES[ev.route] ?? ev.route}`;
    return ev.ok
      ? {
          what: `Download finished: ${site}`,
          // A sticker upload fetches nothing, so it has no size to show.
          detail: [movedBytes(ev) > 0 ? size(movedBytes(ev)) : "", ev.ms ? `in ${duration(ev.ms)}` : "", way].filter(Boolean).join(" "),
        }
      : { what: `Download failed: ${site}`, detail: reasonOf(ev.code).label, bad: isOurs(ev.code) };
  }
  return { what: `Trustpilot prompt ${ev.action ?? ""}`, detail: "" };
}

function Recent({ events, tz, now }: { events: AnalyticsEvent[]; tz: string; now: number }) {
  return (
    <Panel title="Latest activity" aside={events[0] ? `Newest ${agoLabel(events[0].t, now)}` : undefined} className="mt-6">
      {events.length === 0 ? (
        <Empty>Nothing recorded yet.</Empty>
      ) : (
        <table className="a-table">
          <tbody>
            {events.map((ev, i) => {
              const s = sentence(ev);
              return (
                <tr key={`${ev.t}-${i}`}>
                  <td className="w-24 whitespace-nowrap tabular-nums text-[var(--a-muted)]">
                    {now - ev.t < 86_400_000 ? clockTime(ev.t, tz) : dayLabel(ev.t, tz)}
                  </td>
                  <td data-wrap>
                    {s.bad ? <State kind="problem">{s.what}</State> : s.what}
                    {s.detail && <span className="block text-[0.8125rem] text-[var(--a-muted)] sm:hidden">{s.detail}</span>}
                  </td>
                  <td className="a-wide text-[var(--a-muted)]" data-wrap>
                    {s.detail}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
