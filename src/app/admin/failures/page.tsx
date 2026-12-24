import type { Metadata } from "next";
import { isNamedPlatform, platformOf, type ReasonRow } from "@/lib/admin-stats";
import { agoLabel, whenLabel } from "@/lib/day-range";
import { isOurs, reasonOf } from "@/lib/failure-reasons";
import { SITE_URL } from "@/lib/site";
import AdminShell from "../AdminShell";
import { num, pct } from "../format";
import { openDatedPage } from "../load";
import { Bar, Empty, Figures, Panel, State } from "../ui";

export const metadata: Metadata = {
  title: "Admin failures",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function FailuresPage({ searchParams }: Props) {
  const { now, tz, range, stats } = await openDatedPage(searchParams);
  const comparable = stats.dataFrom !== null && stats.dataFrom <= stats.period.previous.start;
  const sum = (rows: ReasonRow[]) => rows.reduce((n, r) => n + r.count, 0);
  const ourLinks = stats.lookupReasons.filter((r) => isOurs(r.code));
  const theirLinks = stats.lookupReasons.filter((r) => !isOurs(r.code));
  const ours = sum(ourLinks);
  const theirs = sum(theirLinks);
  const { lookups, lookupsOk, finished, failed } = stats.now;
  // Of the links that could have worked: not a private video, not a shop.
  const fair = lookupsOk + ours;
  // Not our own address pasted by mistake, and not a wrong link on a site that works.
  const own = new URL(SITE_URL).hostname;
  const wanted = stats.wanted.filter((w) => !w.host.endsWith(own) && !isNamedPlatform(w.host));

  return (
    <AdminShell page="failures" title="Failures" now={now} tz={tz} range={range}>
      <div className="mt-6">
        <Figures
          items={[
            {
              label: "Failed on our side",
              value: num(ours),
              note: lookups > 0 ? `${pct(ours, lookups)} of links checked` : "no links checked yet",
            },
            {
              label: "Links that could not work",
              value: num(theirs),
              note: "private, removed, or not a video link",
            },
            {
              label: "Good links that worked",
              value: fair > 0 ? pct(lookupsOk, fair) : "Not yet known",
              note: "leaving out links that could not work",
            },
            {
              label: "Downloads that failed",
              value: finished + failed > 0 ? num(failed) : "Not yet known",
              note: finished + failed > 0 ? `of ${num(finished + failed)} that ended` : "counted from the next download on",
            },
          ]}
        />
      </div>

      <Panel title="Failed on our side" note="These are the ones worth fixing." className="mt-6">
        <Reasons rows={ourLinks} comparable={comparable} now={now} none="None in this period." />
      </Panel>

      <Panel title="Downloads that failed" note="The link was read, but the file did not arrive." className="mt-6">
        <Reasons rows={stats.downloadReasons} comparable={false} now={now} none="None recorded in this period." />
      </Panel>

      <Panel title="Links that could not work" note="Nothing to fix here, unless a site you support suddenly rises." className="mt-6">
        <Reasons rows={theirLinks} comparable={comparable} now={now} none="None in this period." />
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Sites with the most failures">
          {stats.failingSites.length === 0 ? (
            <Empty>None in this period.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th className="a-num">On our side</th>
                  <th className="a-num">All</th>
                </tr>
              </thead>
              <tbody>
                {stats.failingSites.slice(0, 15).map((s) => (
                  <tr key={s.name}>
                    <td data-wrap>
                      {s.name}
                      <span className="block text-[0.8125rem] text-[var(--a-muted)]">Mostly: {reasonOf(s.topCode).label}</span>
                    </td>
                    <td className="a-num">{s.ours ? num(s.ours) : ""}</td>
                    <td className="a-num">{num(s.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Sites people ask for that we cannot read" note="A site that keeps coming back here is worth looking at.">
          {wanted.length === 0 ? (
            <Empty>None in this period.</Empty>
          ) : (
            <table className="a-table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th className="a-num">Asked for</th>
                  <th className="a-num">Last</th>
                </tr>
              </thead>
              <tbody>
                {wanted.slice(0, 15).map((w) => (
                  <tr key={w.host}>
                    <td data-wrap>{w.host}</td>
                    <td className="a-num">{num(w.count)}</td>
                    <td className="a-num text-[var(--a-muted)]">{agoLabel(w.last, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel title="Latest failures" note="The newest, whatever the period." className="mt-6">
        {stats.recentFailures.length === 0 ? (
          <Empty>None recorded.</Empty>
        ) : (
          <table className="a-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Site</th>
                <th>Reason</th>
                <th className="a-wide">What failed</th>
              </tr>
            </thead>
            <tbody>
              {stats.recentFailures.map((ev, i) => (
                <tr key={`${ev.t}-${i}`}>
                  <td className="whitespace-nowrap text-[var(--a-muted)]">{whenLabel(ev.t, tz, now)}</td>
                  <td data-wrap>{ev.site || ev.host ? platformOf((ev.site ?? ev.host)!) : "not recorded"}</td>
                  <td>
                    <State kind={isOurs(ev.code) ? "problem" : "off"}>{reasonOf(ev.code).label}</State>
                  </td>
                  <td className="a-wide text-[var(--a-muted)]">{ev.type === "result" ? "Download" : "Link"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </AdminShell>
  );
}

function Reasons({ rows, comparable, now, none }: { rows: ReasonRow[]; comparable: boolean; now: number; none: string }) {
  if (rows.length === 0) return <Empty>{none}</Empty>;
  const most = Math.max(...rows.map((r) => r.count));
  return (
    <table className="a-table">
      <thead>
        <tr>
          <th className="w-[62%] sm:w-[45%]">Reason</th>
          <th className="a-wide">Where</th>
          <th className="a-num">Times</th>
          {comparable && <th className="a-num">Before</th>}
          <th className="a-num a-wide">Last</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const reason = reasonOf(r.code);
          return (
            <tr key={r.code}>
              <td>
                {reason.label}
                <span className="block text-[0.8125rem] text-[var(--a-muted)]">{reason.note}</span>
                <Bar part={r.count} whole={most} />
              </td>
              <td className="a-wide text-[var(--a-soft)]" data-wrap>
                {r.sites
                  .slice(0, 4)
                  .map((s) => `${s.name} ${num(s.count)}`)
                  .join(", ")}
              </td>
              <td className="a-num">{num(r.count)}</td>
              {comparable && <td className="a-num text-[var(--a-muted)]">{num(r.before)}</td>}
              <td className="a-num a-wide text-[var(--a-muted)]">{agoLabel(r.last, now)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
