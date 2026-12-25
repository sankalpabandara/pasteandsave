import fsp from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Directories of assistant tools check that a listing comes from the owner of
// this domain by reading a short public text from it. Each text is a file in
// data/well-known on the server, so answering a new check needs no deploy.
// The texts are public by design: a challenge token, or a public key. Only
// these names are ever read, so the address cannot reach any other file.
const PROOFS = new Set(["mcp-registry-auth", "openai-apps-challenge"]);

export async function GET(_request: Request, ctx: { params: Promise<{ proof: string }> }) {
  const { proof } = await ctx.params;
  const none = () =>
    new Response("Not found\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  if (!PROOFS.has(proof)) return none();
  let text = "";
  try {
    text = (await fsp.readFile(path.join(process.cwd(), "data", "well-known", proof), "utf8")).trim();
  } catch {
    return none();
  }
  if (!text || text.length > 500) return none();
  // Exactly the text and nothing after it: one of the directories compares it whole.
  return new Response(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
