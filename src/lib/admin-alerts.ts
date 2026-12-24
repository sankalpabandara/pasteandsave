// What on the site needs a person to look at it, worst first.
//
// The panel had all the numbers and drew no conclusions: on 2026-12-24 eight
// of the nine WARP exits were being refused by YouTube, and nothing on the
// page said so. Each rule here is one sentence about one thing that is wrong,
// with where to look, and no rule fires on a handful of events.
//
// Type-only imports, which the tests drop, so they can load this file alone.

import type { AnalyticsEvent } from "./analytics";
import type { PoolReport } from "./proxy-pool";
import type { ServerStatus } from "./server-status";

export type Alert = {
  level: "problem" | "watch";
  title: string;
  text: string;
  href?: string;
  link?: string;
};

export type AlertInput = {
  now: number;
  events: AnalyticsEvent[];
  isOurs: (code: string | undefined) => boolean;
  platformOf: (raw: string) => string;
  pool: PoolReport | null;
  server: ServerStatus;
  /** Data through the connection today against the ceiling, when one is set. */
  cap: { usedMb: number; capMb: number } | null;
  /** Whether the WhatsApp sticker bot says it is linked. Null when not in use here. */
  stickerBot: boolean | null;
  seo: { errors: number; at: number } | null;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const share = (a: number, b: number) => Math.round((a / b) * 100);

export function alertsFor(input: AlertInput): Alert[] {
  const { now, events, isOurs, platformOf, pool, server } = input;
  const problems: Alert[] = [];
  const watch: Alert[] = [];

  // Events are in order, so the last day is at the end.
  let from = events.length;
  while (from > 0 && events[from - 1]!.t >= now - 2 * DAY) from--;
  const recent = events.slice(from);
  const lastDay = recent.filter((ev) => ev.t >= now - DAY);

  // A platform whose links are failing on our side.
  const links = new Map<string, { ok: number; ours: number }>();
  for (const ev of lastDay) {
    if (ev.type !== "lookup" || ev.t < now - 6 * HOUR) continue;
    const where = ev.site ?? ev.host;
    if (!where) continue;
    const row = links.get(platformOf(where)) ?? { ok: 0, ours: 0 };
    if (ev.ok) row.ok++;
    else if (isOurs(ev.code)) row.ours++;
    links.set(platformOf(where), row);
  }
  for (const [name, row] of [...links].sort((a, b) => b[1].ours - a[1].ours)) {
    const total = row.ok + row.ours;
    if (row.ours < 4 || row.ours / total < 0.5) continue;
    problems.push({
      level: "problem",
      title: `${name} links are failing`,
      text: `${row.ours} of ${total} in the last 6 hours failed on our side.`,
      href: "/admin/failures?range=1d",
      link: "See the reasons",
    });
  }

  // Downloads that start and do not finish.
  const results = lastDay.filter((ev) => ev.type === "result");
  const failed = results.filter((ev) => !ev.ok && isOurs(ev.code)).length;
  if (results.length >= 10 && failed / results.length >= 0.2) {
    const list = failed / results.length >= 0.4 ? problems : watch;
    list.push({
      level: list === problems ? "problem" : "watch",
      title: `${share(failed, results.length)}% of downloads are not finishing`,
      text: `${failed} of ${results.length} in the last 24 hours failed on our side.`,
      href: "/admin/failures?range=1d",
      link: "See the reasons",
    });
  }

  if (pool) {
    const good = pool.members.filter((m) => m.healthy).length;
    const all = pool.members.length;
    if (pool.stale) {
      problems.push({
        level: "problem",
        title: "The exit manager has stopped",
        text: "It has not written its list of WARP exits for over 15 minutes, so the site is using one exit for everything.",
        href: "/admin/connections",
        link: "See the exits",
      });
    } else if (all > 0 && good === 0) {
      problems.push({
        level: "problem",
        title: "No WARP exit is working",
        text: `YouTube is refusing all ${all}. YouTube links go through Tor until one recovers, which is slower.`,
        href: "/admin/connections",
        link: "See the exits",
      });
    } else if (all > 2 && good / all <= 1 / 3) {
      watch.push({
        level: "watch",
        title: `Only ${good} of ${all} WARP exits ${good === 1 ? "is" : "are"} working`,
        text: "YouTube is refusing the others. Links it refuses here go through Tor, which is slower.",
        href: "/admin/connections",
        link: "See the exits",
      });
    }
  }
  if (server.tor === false) {
    problems.push({
      level: "problem",
      title: "Tor is not answering",
      text: "It is the way round for YouTube and age checked sites when the WARP exits are refused.",
      href: "/admin/connections",
      link: "See the connections",
    });
  }

  if (input.cap && input.cap.usedMb >= input.cap.capMb) {
    problems.push({
      level: "problem",
      title: "Today's data limit has been reached",
      text: `Sites that need a connection are paused until midnight UTC. The limit is ${input.cap.capMb.toLocaleString("en-US")} MB, set by YTDLP_PROXY_DAILY_MB.`,
      href: "/admin/connections",
      link: "See the data",
    });
  }

  if (server.disk) {
    const used = 1 - server.disk.free / server.disk.total;
    if (used >= 0.85) {
      const list = used >= 0.95 ? problems : watch;
      list.push({
        level: list === problems ? "problem" : "watch",
        title: `The server's disk is ${Math.round(used * 100)}% full`,
        text: "Downloads stop working when it fills up.",
      });
    }
  }
  if (server.memory.free / server.memory.total < 0.08) {
    watch.push({ level: "watch", title: "The server is low on memory", text: "Large downloads may be stopped by the system." });
  }

  // Counting has stopped, or nobody can reach the site.
  const yesterday = recent.filter((ev) => ev.type === "pageview" && ev.t < now - DAY).length;
  const lastVisit = lastDay.findLast((ev) => ev.type === "pageview")?.t ?? 0;
  if (yesterday >= 100 && now - lastVisit > 3 * HOUR) {
    problems.push({
      level: "problem",
      title: "No visits counted for 3 hours",
      text: `There were ${yesterday.toLocaleString("en-US")} the day before. Open the site to check that it loads.`,
      href: "/",
      link: "Open the site",
    });
  }

  const released = /^(\d{4})\.(\d{1,2})\.(\d{1,2})/.exec(server.ytdlp ?? "");
  const age = released ? now - Date.UTC(+released[1]!, +released[2]! - 1, +released[3]!) : 0;
  if (age > 60 * DAY) {
    watch.push({
      level: "watch",
      title: `yt-dlp is ${Math.round(age / DAY)} days old`,
      text: "Sites change often, and an old copy stops reading them.",
    });
  }
  if (input.stickerBot === false) {
    watch.push({
      level: "watch",
      title: "The WhatsApp sticker bot is not linked",
      text: "The sticker pages work, but only offer the file. It needs linking again with the spare phone.",
    });
  }
  if (input.seo && input.seo.errors > 0) {
    watch.push({
      level: "watch",
      title: `The search check found ${input.seo.errors} error${input.seo.errors === 1 ? "" : "s"}`,
      text: "Pages with an error can drop out of Google.",
      href: "/admin/seo",
      link: "See the pages",
    });
  }
  return [...problems, ...watch];
}
