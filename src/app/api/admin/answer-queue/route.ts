import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin-guard";
import { decideItem } from "@/lib/inbox-store";

export const runtime = "nodejs";

const STATUSES = new Set(["draft", "approved", "rejected"]);

// Admin only. Records a decision on one item in the question inbox. It changes
// the queue file and nothing else: no page is published from here.
export async function POST(request: NextRequest) {
  if (!(await isAdmin())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send JSON like {\"id\":\"...\",\"status\":\"approved\"}." }, { status: 400 });
  }
  const { id, status } = (body ?? {}) as { id?: unknown; status?: unknown };
  if (typeof id !== "string" || id.length === 0 || id.length > 200 || typeof status !== "string" || !STATUSES.has(status)) {
    return Response.json({ error: "id must be a string and status one of draft, approved, rejected." }, { status: 400 });
  }
  const ok = await decideItem(id, status as "draft" | "approved" | "rejected");
  return ok ? Response.json({ ok: true }) : Response.json({ error: "No such item." }, { status: 404 });
}
