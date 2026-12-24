import type { Metadata } from "next";
import { connectionBytesSince, platformOf } from "@/lib/admin-stats";
import { agoLabel, dayLabel, hourLabel, weekdayLabel, whenLabel } from "@/lib/day-range";
import { PROXY_DAILY_MB, budgetDayStart } from "@/lib/proxy-budget";
import { poolReport } from "@/lib/proxy-pool";
import { routingReport } from "@/lib/proxy-routing";
import { serverStatus } from "@/lib/server-status";
import AdminShell from "../AdminShell";
import { ROUTE_NAMES, duration, num, pct, plural, size } from "../format";
import { openDatedPage } from "../load";
import { Bar, Empty, Facts, Figures, Panel, State } from "../ui";

export const metadata: Metadata = {
  title: "Admin connections",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

const WHAT: Record<string, string> = {
  direct: "Straight from the server",
  warp: "Cloudflare's free network, used for YouTube",
  tor: "Used when WARP is refused, and for some age checked sites",
  proxy: "An address set in the server's settings",
};

export default async function ConnectionsPage({ searchParams }: Props) {
  const { now, tz, range, events, stats } = await openDatedPage(searchParams);
  const server = await serverStatus();
  const pool = poolReport(now);
  const working = pool?.members.filter((m) => m.healthy).length ?? 0;
  const routing = Object.entries(routingReport()).sort((a, b) => a[1].ageMinutes - b[1].ageMinutes);
  const routes = stats.routes.filter((r) => r.downloads > 0 || r.bytes > 0);
  const mostBytes = Math.max(...routes.map((r) => r.bytes), 1);
  const through = stats.routes.filter((r) => r.route !== "direct").reduce((n, r) => n + r.bytes, 0);
  const days = stats.buckets.filter((b) => b.start <= now && Object.values(b.bytes).some((n) => n > 0)).reverse();
  const ended = stats.now.finished + stats.now.failed;

  return (
    <AdminShell page="connections" title="Connections" now={now} tz={tz} range={range}>
      <p className="mt-4 max-w-[75ch] text-[var(--a-soft)]">
        Some sites refuse the server&apos;s own address, so those downloads go through WARP or Tor. Both are free, however much
        data they carry.
      </p>

      <div className="mt-6">
        <Figures
          items={[
            {
              label: "WARP exits working",
              value: pool ? `${working} of ${pool.members.length}` : "No list",
              note: pool ? `list written ${agoLabel(pool.updatedAt, now)}` : "the exit manager runs only on the server",
            },
            {
              label: "Tor",
              value: server.tor === null ? "Off" : server.tor ? "Answering" : "Not answering",
              note: server.tor === null ? "switched off in the settings" : "checked just now",
            },
            {
              label: "Data through WARP and Tor",
              value: size(through),
              note: stats.now.bytes > 0 ? `${pct(through, stats.now.bytes)} of all data moved` : "measured from the next download on",
            },
            {
              label: "Needed a second try",
              value: ended > 0 ? pct(stats.retried, ended) : "Not yet known",
              note: ended > 0 ? `${num(stats.retried)} of ${num(ended)} downloads` : "measured from the next download on",
            },
          ]}
        />
        {stats.resultsFrom !== null && stats.resultsFrom > stats.period.since && (
          <p className="mt-2 text-[0.8125rem] text-[var(--a-muted)]">
            Data is measured since {whenLabel(stats.resultsFrom, tz, now)}. The older counter was a guess for each download and has
            been removed.
          </p>
        )}
      </div>

      {PROXY_DAILY_MB > 0 && (
        <Panel title="Daily data limit" note="Set by YTDLP_PROXY_DAILY_MB. Starts again at midnight UTC." className="mt-6">
          <Facts
            items={[
              ["Used today", size(connectionBytesSince(events, budgetDayStart(now)))],
              ["Limit", `${num(PROXY_DAILY_MB)} MB`],
            ]}
          />
        </Panel>
      )}

      <Panel title="Downloads by connection" className="mt-6">
        {routes.length === 0 ? (
          <Empty>No finished downloads recorded in this period yet.</Empty>
        ) : (
          <table className="a-table">
            <thead>
              <tr>
                <th className="w-[62%] sm:w-[40%]">Connection</th>
                <th className="a-num">Data</th>
                <th className="a-num">Downloads</th>
                <th className="a-num">Finished</th>
                <th className="a-num a-wide">Average time</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={r.route}>
                  <td>
                    {ROUTE_NAMES[r.route] ?? r.route}
                    <span className="block text-[0.8125rem] text-[var(--a-muted)]">{WHAT[r.route]}</span>
                    <Bar part={r.bytes} whole={mostBytes} />
                  </td>
                  <td className="a-num">{size(r.bytes)}</td>
                  <td className="a-num">{num(r.downloads)}</td>
                  <td className="a-num">{pct(r.finished, r.downloads, "")}</td>
                  <td className="a-num a-wide">{r.finished > 0 ? duration(r.ms / r.finished) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel
        title="WARP exits"
        note="Each exit is tested against YouTube. One that is refused gets a new address and is tried again."
        className="mt-6"
      >
        {!pool ? (
          <Empty>There is no list of exits on this machine.</Empty>
        ) : (
          <>
            {pool.stale && (
              <p className="mb-3">
                <State kind="problem">The manager has stopped writing this list, so the site is not using it.</State>
              </p>
            )}
            <table className="a-table">
              <thead>
                <tr>
                  <th>Exit</th>
                  <th>State</th>
                  <th className="a-wide">Address YouTube sees</th>
                  <th className="a-num">Last tested</th>
                </tr>
              </thead>
              <tbody>
                {pool.members.map((m) => (
                  <tr key={m.name}>
                    <td>{m.name === "host" ? "Main exit" : m.name.replace(/^ps-warp-/, "Exit ")}</td>
                    <td>
                      {m.healthy ? (
                        <State kind="good">Working</State>
                      ) : m.exit && m.exit !== "unknown" ? (
                        <State kind="watch">Refused by YouTube</State>
                      ) : (
                        <State kind="problem">Not connected</State>
                      )}
                    </td>
                    <td className="a-wide text-[var(--a-muted)]" data-wrap>
                      {m.exit && m.exit !== "unknown" ? m.exit : "none"}
                    </td>
                    <td className="a-num text-[var(--a-muted)]">{m.checkedAt ? agoLabel(m.checkedAt * 1000, now) : "never"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title={range === 1 ? "Data by the hour" : "Data by day"}>
          {days.length === 0 ? (
            <Empty>Nothing measured in this period yet.</Empty>
          ) : (
            <div className="max-h-96 overflow-y-auto">
              <table className="a-table">
                <thead>
                  <tr>
                    <th>{range === 1 ? "Hour" : "Day"}</th>
                    {routes.map((r) => (
                      <th key={r.route} className="a-num">
                        {ROUTE_NAMES[r.route] ?? r.route}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {days.map((b) => (
                    <tr key={b.start}>
                      <td className="whitespace-nowrap">
                        {range === 1 ? hourLabel(b.start, tz) : range === 90 ? dayLabel(b.start, tz) : weekdayLabel(b.start, tz)}
                      </td>
                      {routes.map((r) => (
                        <td key={r.route} className="a-num">
                          {b.bytes[r.route] ? size(b.bytes[r.route]!) : ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel
          title="How the server reaches each site"
          note="Learned from downloads, and asked again after a while."
          aside={routing.length ? plural(routing.length, "address", "addresses") : undefined}
        >
          {routing.length === 0 ? (
            <Empty>Nothing learned yet.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Way</th>
                  <th className="a-num">Learned</th>
                </tr>
              </thead>
              <tbody>
                {routing.map(([host, v]) => (
                  <tr key={host}>
                    <td data-wrap>
                      {platformOf(host)}
                      {platformOf(host) !== host && <span className="block text-[0.8125rem] text-[var(--a-muted)]">{host}</span>}
                    </td>
                    <td>{v.direct ? "Direct" : "Through a connection"}</td>
                    <td className="a-num text-[var(--a-muted)]">{agoLabel(now - v.ageMinutes * 60_000, now)}</td>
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
