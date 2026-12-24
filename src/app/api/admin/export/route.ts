import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { isAdmin } from "@/lib/admin-guard";
import { daysCsv, summarise } from "@/lib/admin-stats";
import { readEvents } from "@/lib/analytics";
import { TZ_COOKIE, isoDay, periodOf, rangeFrom, timeZoneFrom } from "@/lib/day-range";
import { isOurs } from "@/lib/failure-reasons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The chosen period as a CSV file, a line for each day (or hour, for today). */
export async function GET(request: NextRequest) {
  if (!(await isAdmin())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const now = Date.now();
  const tz = timeZoneFrom((await cookies()).get(TZ_COOKIE)?.value);
  const range = rangeFrom(request.nextUrl.searchParams.get("range"));
  const stats = summarise(await readEvents(), periodOf(range, tz, now), { isOurs });
  const label = (ms: number) =>
    range === 1
      ? `${isoDay(ms, tz)} ${new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms)}`
      : isoDay(ms, tz);
  return new Response(daysCsv(stats, label, now), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pasteandsave-${isoDay(now, tz)}-${range}d.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
