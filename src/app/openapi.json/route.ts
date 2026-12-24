import { FACT_GROUPS } from "@/content/facts";
import { openApiDoc } from "@/lib/openapi";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

// The OpenAPI description of the public JSON endpoints. Built from the same
// topic list the facts endpoint accepts, so the two cannot disagree.
export function GET() {
  return Response.json(openApiDoc(SITE_URL.replace(/\/$/, ""), FACT_GROUPS.map((g) => g.key)), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
