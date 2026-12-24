import type { Metadata } from "next";
import { readQueue, readReach } from "@/lib/inbox-store";
import { fallFromPeak, type CrawlRow, type ReferralRow } from "@/lib/ai-reach";
import { dayLabel, whenLabel } from "@/lib/day-range";
import AdminShell from "../AdminShell";
import { num } from "../format";
import { openPage } from "../load";
import { Empty, Panel } from "../ui";
import QueueButtons from "./QueueButtons";

export const metadata: Metadata = {
  title: "Admin AI reach",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const KIND_TEXT: Record<string, string> = {
  "ai-user": "Fetches a page for a person asking an assistant",
  "ai-search": "Builds the index an assistant searches",
  "ai-training": "Collects text for model training",
  search: "Search engine",
  other: "Other",
};

function Referrals({ rows }: { rows: ReferralRow[] }) {
  if (rows.length === 0) return <Empty>No visits from assistants or search engines in this period.</Empty>;
  return (
    <table className="a-table">
      <thead>
        <tr>
          <th>Source and its most visited pages</th>
          <th className="a-num">Visits</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.source}>
            <td data-wrap>
              {r.source}
              <span className="block text-[0.8125rem] text-[var(--a-muted)]">
                {r.topLanding.map((l) => `${l.path} (${num(l.count)})`).join(", ")}
              </span>
            </td>
            <td className="a-num">{num(r.visits)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Crawls({ rows }: { rows: CrawlRow[] }) {
  if (rows.length === 0) return <Empty>No bot reads logged in this period.</Empty>;
  return (
    <table className="a-table">
      <thead>
        <tr>
          <th>Bot and what it is for</th>
          <th className="a-num">Reads</th>
          <th className="a-num a-wide">Pages</th>
          <th className="a-num a-wide">Markdown</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.bot}>
            <td data-wrap>
              {r.bot}
              <span className="block text-[0.8125rem] text-[var(--a-muted)]">{KIND_TEXT[r.kind]}</span>
            </td>
            <td className="a-num">{num(r.requests)}</td>
            <td className="a-num a-wide">{num(r.pages)}</td>
            <td className="a-num a-wide">{num(r.markdownRequests)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function ReachPage() {
  const { now, tz } = await openPage();
  const [reach, queue] = await Promise.all([readReach(), readQueue()]);
  const drafts = queue.filter((q) => q.status === "draft").sort((a, b) => b.score - a.score);
  const decided = queue.filter((q) => q.status !== "draft").sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0));
  // Judged at the time of the snapshot, so the month in progress is scaled by the days the snapshot had.
  const drop = reach ? fallFromPeak(reach.monthly, "ChatGPT", reach.generatedAt) : null;
  const week = reach?.windows.find((w) => w.days === 7);
  const month = reach?.windows.find((w) => w.days === 28);

  return (
    <AdminShell page="reach" title="AI reach" now={now} tz={tz}>
      {!reach ? (
        <p className="mt-4 max-w-[70ch] text-[var(--a-soft)]">
          No figures yet. They are first written when the daily check runs, or when you press Check the pages now on the
          Search page.
        </p>
      ) : (
        <>
          <p className="mt-4 max-w-[70ch] text-[var(--a-soft)]">
            Counted {whenLabel(reach.generatedAt, tz, now)}.
            {reach.crawlsFrom
              ? ` Bot reads have been logged since ${dayLabel(reach.crawlsFrom, tz)}, so a period may be shorter than it says.`
              : " Bot reads have not been logged yet."}{" "}
            A bot name comes from the request itself, which anyone can copy, so the counts are what was claimed.
          </p>

          {drop && drop.drop >= 0.3 && (
            <p className="mt-4 max-w-[70ch]">
              ChatGPT sent {num(drop.peak)} visits in {drop.peakMonth} and about {num(drop.latest)} in {drop.latestMonth}
              {drop.latestIsProjected ? " (scaled up from the days so far)" : ""}, a fall of {Math.round(drop.drop * 100)}%.
              The cause is not known from this data.
            </p>
          )}

          <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-start">
            <Panel title="Visits from assistants and search, 7 days">
              <Referrals rows={week?.referrals ?? []} />
            </Panel>
            <Panel title="Visits from assistants and search, 28 days">
              <Referrals rows={month?.referrals ?? []} />
            </Panel>
            <Panel title="Bots that read the pages, 7 days">
              <Crawls rows={week?.crawls ?? []} />
            </Panel>
            <Panel title="Bots that read the pages, 28 days">
              <Crawls rows={month?.crawls ?? []} />
            </Panel>
          </div>
        </>
      )}

      <Panel
        title="Question inbox"
        note="Questions people seem to be asking, found in the numbers above, the status checks and Search Console. Each draft uses only checked facts and measured numbers. Nothing is published from here: approving a draft only marks it as ready for you to use."
        className="mt-6"
      >
        {drafts.length === 0 ? (
          <Empty>Nothing waiting. New questions appear after the daily check.</Empty>
        ) : (
          <ul>
            {drafts.map((q) => (
              <li key={q.id} className="border-t border-[var(--a-line)] py-4 first:border-t-0 first:pt-0 last:pb-0">
                <p className="font-semibold">{q.question}</p>
                <p className="mt-1 max-w-[70ch] text-[0.8125rem] text-[var(--a-muted)]">{q.evidence}</p>
                {q.answer ? (
                  <p className="mt-3 max-w-[70ch] whitespace-pre-line">{q.answer}</p>
                ) : (
                  <p className="mt-3 text-[var(--a-muted)]">No draft answer: nothing checked covers this yet.</p>
                )}
                <p className="mt-2 max-w-[70ch] text-[var(--a-soft)]">Before using it: {q.needs}</p>
                <div className="mt-3">
                  <QueueButtons id={q.id} status={q.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {decided.length > 0 && (
        <Panel title="Decided questions" className="mt-6">
          <ul>
            {decided.map((q) => (
              <li key={q.id} className="border-t border-[var(--a-line)] py-3 first:border-t-0 first:pt-0 last:pb-0">
                <p>
                  <span className="font-semibold">{q.status === "approved" ? "Approved" : "Rejected"}:</span> {q.question}
                </p>
                <div className="mt-2">
                  <QueueButtons id={q.id} status={q.status} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </AdminShell>
  );
}
