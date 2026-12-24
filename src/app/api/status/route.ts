import { getHealth, readStatusLog } from "@/lib/status-store";
import { statusJson } from "@/lib/status-json";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const base = SITE_URL.replace(/\/$/, "");

// Public and read only. Aggregate counts for a fixed list of mainstream sites:
// no links, no addresses, no visitor data. Open to any origin so a page or an
// assistant can read it.
export async function GET() {
  const [report, log] = await Promise.all([getHealth(), readStatusLog()]);
  return Response.json(statusJson(report, log.changes, base), {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Max-Age": "86400",
    },
  });
}
