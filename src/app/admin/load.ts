import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/admin-guard";
import { summarise, type AdminStats } from "@/lib/admin-stats";
import { readEvents, type AnalyticsEvent } from "@/lib/analytics";
import { TZ_COOKIE, periodOf, rangeFrom, timeZoneFrom, type RangeDays } from "@/lib/day-range";
import { isOurs } from "@/lib/failure-reasons";

type Search = Promise<{ [key: string]: string | string[] | undefined }>;

/** Who is reading, when, and in which time zone. Sends strangers to sign in. */
export async function openPage(): Promise<{ now: number; tz: string }> {
  await requireAdmin();
  return { now: Date.now(), tz: timeZoneFrom((await cookies()).get(TZ_COOKIE)?.value) };
}

/** The same, with the chosen period's figures. */
export async function openDatedPage(searchParams: Search): Promise<{
  now: number;
  tz: string;
  range: RangeDays;
  events: AnalyticsEvent[];
  stats: AdminStats;
}> {
  const { now, tz } = await openPage();
  const range = rangeFrom((await searchParams).range);
  const events = await readEvents();
  return { now, tz, range, events, stats: summarise(events, periodOf(range, tz, now), { isOurs }) };
}
