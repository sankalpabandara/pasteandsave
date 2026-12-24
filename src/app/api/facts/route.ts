import { factsPayload } from "@/content/facts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The checked facts as JSON, the same record the Markdown pages and the MCP
// tool read. Public, read only, open to any origin.
export function GET(request: Request) {
  const topic = new URL(request.url).searchParams.get("topic") ?? undefined;
  const payload = factsPayload(topic);
  if (!payload) {
    return Response.json(
      { error: "Unknown topic. Use one of the names in the topics list, or leave it out for all of them." },
      { status: 400, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } },
    );
  }
  return Response.json(payload, {
    headers: { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" },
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
