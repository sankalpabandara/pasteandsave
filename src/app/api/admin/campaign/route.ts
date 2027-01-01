import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin-guard";
import { campaignFilms } from "@/lib/campaign";
import { campaignProblem, cleanCampaign, readCampaign, writeCampaign } from "@/lib/campaign-rules";
import { dropCodes } from "@/lib/campaign-store";
import { stickerStoreDir } from "@/lib/sticker-codes";

export const runtime = "nodejs";

/**
 * {"on": true} or {"on": false} moves the switch and nothing else. {"settings": …}
 * saves the rest and leaves the switch alone, so a form that was opened while the
 * campaign ran cannot start it again.
 */
export async function POST(request: NextRequest) {
  if (!(await isAdmin())) return Response.json({ error: "Not signed in." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { on?: unknown; settings?: unknown } | null;
  const now = readCampaign();

  let next = now;
  if (typeof body?.on === "boolean") {
    next = { ...now, on: body.on };
  } else {
    const problem = campaignProblem(body?.settings);
    if (problem) return Response.json({ error: problem }, { status: 400 });
    next = { ...cleanCampaign(body?.settings), on: now.on };
    if (!campaignFilms().includes(next.film)) return Response.json({ error: "That film is not on the server." }, { status: 400 });
  }

  try {
    writeCampaign(next);
    if (!next.on) await dropCodes(stickerStoreDir());
  } catch {
    return Response.json({ error: "The server could not write the settings." }, { status: 500 });
  }
  return Response.json({ ok: true });
}
