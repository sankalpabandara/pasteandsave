// An optional daily ceiling on data through the connection YTDLP_PROXY names.
//
// Off by default, and off on the server: that connection is Cloudflare WARP,
// which is free. It is here for the day somebody puts a metered proxy in its
// place, so a busy day or abuse cannot drain it overnight.
//
// This file used to keep its own tally as well, a flat 120 MB for each video
// and 12 MB for each MP3, added again every time a download was started over.
// The panel showed that tally as fact. What is counted now is what each
// download really fetched (see traffic.ts), read back from the event log, so
// there is one record and nothing to drift away from it.
//
// No relative imports, so the tests can load this file on its own.

/** Megabytes a day, 0 for no ceiling. */
export const PROXY_DAILY_MB = (() => {
  const n = Number(process.env.YTDLP_PROXY_DAILY_MB);
  return Number.isFinite(n) && n >= 0 ? n : 0;
})();

/** The ceiling's day is a UTC day, whoever is reading. */
export function budgetDayStart(now: number): number {
  return Math.floor(now / 86_400_000) * 86_400_000;
}

/**
 * False once today's data has reached the ceiling. The tally is only asked
 * for when there is a ceiling to hold it against. Downloads still running are
 * not in it yet, so the day can end up to three files over.
 */
export async function proxyBudgetOk(
  spentSince: (since: number) => Promise<number>,
  now = Date.now(),
): Promise<boolean> {
  if (PROXY_DAILY_MB === 0) return true;
  return (await spentSince(budgetDayStart(now))) < PROXY_DAILY_MB * 1024 * 1024;
}
