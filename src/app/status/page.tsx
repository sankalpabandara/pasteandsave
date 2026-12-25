import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { agentAlternate } from "@/i18n/meta";
import { getHealth, readStatusLog } from "@/lib/status-store";
import { MIN_CHECKS, STATE_LABEL, CODE_MEANING, type HealthState } from "@/lib/platform-health";
import { toolPageFor, formatChecked, formatAgo, pct } from "@/lib/status-text";

// Read fresh: the numbers come from the last few minutes of real link checks.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Is PasteAndSave working? Download status of each site",
  description:
    "Whether downloads work for each site right now, worked out from the links people pasted in the last 7 days. Private and removed posts are not counted against a site.",
  alternates: { canonical: "/status", types: agentAlternate("/status") },
};

// The working state is plain text, and only the two bad states take a colour.
const STATE_CLASS: Record<HealthState, string> = {
  working: "font-semibold text-neutral-900 dark:text-white",
  "some-failures": "font-semibold text-amber-700 dark:text-amber-400",
  "mostly-failing": "font-semibold text-red-700 dark:text-red-400",
  "no-data": "text-neutral-500 dark:text-neutral-400",
};

export default async function StatusPage() {
  const [report, log] = await Promise.all([getHealth(), readStatusLog()]);
  const now = report.generatedAt;
  const rows = [...report.platforms].sort((a, b) => b.week.counted - a.week.counted);

  return (
    <>
      <Header />
      <main>
        <section className="mx-auto max-w-3xl px-4 pb-6 pt-10 sm:pt-16">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-neutral-900 sm:text-5xl dark:text-white">
            Is PasteAndSave working today?
          </h1>
          <p className="mt-5 text-neutral-600 dark:text-neutral-400">
            This is the download status of each site, worked out from the links people pasted into
            PasteAndSave. For every site we count the checks from the last 7 days that gave a
            download list, and the ones that failed because of us or the site. Updated{" "}
            {formatChecked(now)}.
          </p>
          <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
            A link that fails because the post is private, removed, age restricted or not a video is
            the link&apos;s fault, so it is never counted against a site. A site needs at least{" "}
            {MIN_CHECKS} checks in the week before it gets a status. A busy day can lower the status
            before the week does.
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-4 pb-8">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Download status of each site, last 7 days</caption>
              <thead>
                <tr className="border-b border-black/10 text-neutral-500 dark:border-white/15 dark:text-neutral-400">
                  <th scope="col" className="py-2 pr-3 font-medium">Site</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Success rate</th>
                  <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Checks</th>
                  <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">Last success</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const tool = toolPageFor(p.slug);
                  return (
                    <tr key={p.slug} className="border-b border-black/5 align-top dark:border-white/10">
                      <th scope="row" className="py-3 pr-3 font-medium text-neutral-900 dark:text-white">
                        {tool ? (
                          <Link href={`/${tool}`} className="hover:underline">
                            {p.name}
                          </Link>
                        ) : (
                          p.name
                        )}
                      </th>
                      <td className={`py-3 pr-3 ${STATE_CLASS[p.state]}`}>
                        {STATE_LABEL[p.state]}
                        {p.topServiceCode && p.state !== "working" && p.state !== "no-data" ? (
                          <span className="mt-0.5 block text-xs font-normal text-neutral-500 dark:text-neutral-400">
                            Most common problem: {CODE_MEANING[p.topServiceCode] ?? "an error we could not name"}
                          </span>
                        ) : null}
                        <span className="mt-0.5 block text-xs font-normal text-neutral-500 sm:hidden dark:text-neutral-400">
                          {p.week.counted} checks. Last success:{" "}
                          {p.lastOkAt ? formatAgo(now, p.lastOkAt).toLowerCase() : "none this week"}.
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                        {p.state === "no-data" ? "Too few" : pct(p.week.rate)}
                      </td>
                      <td className="hidden py-3 pr-3 text-right tabular-nums text-neutral-700 sm:table-cell dark:text-neutral-300">
                        {p.week.counted}
                      </td>
                      <td className="hidden py-3 text-right text-neutral-700 sm:table-cell dark:text-neutral-300">
                        {p.lastOkAt ? formatAgo(now, p.lastOkAt) : "None this week"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
            Other sites work too, but too few people paste them for a status to mean anything. See
            the{" "}
            <Link href="/supported-sites" className="underline">
              full list of supported sites
            </Link>
            .
          </p>
        </section>

        <section className="mx-auto max-w-3xl px-4 pb-8">
          <h2 className="font-display text-xl font-bold text-neutral-900 sm:text-2xl dark:text-white">
            Recent changes
          </h2>
          {log.changes.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
              No site has changed status since this page began keeping a record.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm text-neutral-700 dark:text-neutral-300">
              {log.changes.slice(0, 12).map((c) => (
                <li key={`${c.slug}-${c.t}`}>
                  {formatChecked(c.t)}: {c.name} went from {STATE_LABEL[c.from].toLowerCase()} to{" "}
                  {STATE_LABEL[c.to].toLowerCase()}.
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mx-auto max-w-3xl px-4 pb-16">
          <h2 className="font-display text-xl font-bold text-neutral-900 sm:text-2xl dark:text-white">
            If your link does not work
          </h2>
          <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            Most failed links are private posts, deleted videos, or pages that are not a video at
            all. Open the link in a private browser window. If you can play it there, paste it again.
            If a site shows a low status above, try again later or tell us on the{" "}
            <Link href="/" className="underline">
              home page
            </Link>
            . The same numbers are available to programs as{" "}
            <Link href="/api/status" prefetch={false} className="underline">
              JSON
            </Link>
            , and an assistant can look them up with{" "}
            <Link href="/assistant-tools" className="underline">
              our tools for assistants
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </>
  );
}
