import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import {
  ACCESS_COOKIE,
  VISIT_COOKIE,
  answerFor,
  campaignGate,
  campaignName,
  giveCode,
  newAccess,
  newPass,
  previewKind,
  type Gate,
} from "@/lib/campaign";
import { campaignSecret } from "@/lib/campaign-rules";
import {
  VISIT_TTL_MS,
  catchUp,
  countOne,
  isRef,
  moveVisit,
  noteVisit,
  readVisit,
  startVisit,
  type Visit,
} from "@/lib/campaign-store";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { stickerStoreDir } from "@/lib/sticker-codes";

export const runtime = "nodejs";

// The campaign in front of the Status compressor, one visit at a time. The
// visit is the one in the visitor's own cookie; nobody can name another.
//
//   GET                     where the visit is now. The page asks every few seconds
//                           while a film is on its way.
//   POST {"do": "show"}     the panel is on the screen: begins a visit, or goes on with it
//   POST {"do": "tapped"}   the WhatsApp button was tapped
//   POST {"do": "again"}    a new code
//   POST {"do": "shared"}   the visitor says they shared the film. Nobody can check that.
//   POST {"do": "skip"}     on without sharing
//   POST {"do": "opened"}   after that: a video of their own was opened, or its clip
//        {"do": "made"}     is finished. Only counted.
//   POST {"do": "ref"}      the visit came from the link in a shared caption
//
// Every answer says where the visit is, so asking twice does no harm. It holds a
// pass once the visitor is through.

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (status: number) => answer({ error: status }, status);

const keep = (seconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: seconds,
});

/** Only our own pages may change anything. */
function fromOurPage(request: NextRequest): boolean {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return false;
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return !origin || URL.parse(origin)?.host === request.headers.get("host");
}

// A phone network puts very many people behind one address, so the limit for an
// address is wide and the one for a visit is narrow.
const tooMany = (request: NextRequest, visit: Visit | null) =>
  !rateLimit(`campaign:${clientIp(request)}`, 20_000, 10 * 60_000) ||
  (visit !== null && !rateLimit(`campaign-visit:${visit.key}`, 400, 10 * 60_000));

/** Switched off, over or broken in the middle of a visit. Nobody waits for it then, except with the film in hand. */
const endedFor = (visit: Visit, because: Gate["because"]) =>
  !visit.preview && !visit.film && because !== null && !["bot", "full", "country", "access"].includes(because);

const done = (visit: Visit) => visit.state === "ACCESS_UNLOCKED" || visit.state === "ACCESS_GRANTED_WITHOUT_SHARING";

export async function GET(request: NextRequest) {
  const dir = stickerStoreDir();
  const visit = await readVisit(dir, request.cookies.get(VISIT_COOKIE)?.value);
  if (tooMany(request, visit)) return fail(429);
  if (!visit) return fail(404);
  const { settings, because } = await campaignGate(request);
  const now = await catchUp(dir, visit);
  const through = done(now) || endedFor(now, because) || (because === "access" && !now.preview);
  return answer({ ...answerFor(now, settings), ...(through && { pass: newPass() }) });
}

export async function POST(request: NextRequest) {
  if (!fromOurPage(request)) return fail(403);
  if (Number(request.headers.get("content-length") ?? 0) > 1000) return fail(413);
  const body = (await request.json().catch(() => null)) as { do?: unknown; preview?: unknown; r?: unknown } | null;
  const dir = stickerStoreDir();
  const store = await cookies();
  const found = await readVisit(dir, request.cookies.get(VISIT_COOKIE)?.value);
  if (tooMany(request, found)) return fail(429);
  const { settings, because } = await campaignGate(request);

  /**
   * Where the visit is, with a new code. When there is none to give, the page
   * opens: nobody has to wait for us.
   */
  const withCode = async (visit: Visit) => {
    const next = await giveCode(visit, settings);
    return answer(next.codes > visit.codes ? answerFor(next, settings) : { pass: newPass() });
  };

  /** Opens the compressor, and remembers it for the next visit. */
  const through = (visit: Visit) => {
    if (!visit.preview) store.set(ACCESS_COOKIE, newAccess(settings), keep(settings.accessDays * 86_400));
    return answer({ ...answerFor(visit, settings), pass: newPass() });
  };

  if (body?.do === "show") {
    const preview = previewKind(body.preview);
    if (!preview && because !== null) return answer({ pass: newPass() });
    // A preview begins afresh each time the page is opened.
    let visit = preview || found?.preview ? null : found && (await catchUp(dir, found));
    // Through already, but the cookie that said so is gone.
    if (visit && done(visit)) return through(visit);
    if (!visit) {
      // More new visits than this from one address are not people.
      if (!preview && !rateLimit(`campaign-new:${clientIp(request)}`, 500, 60 * 60_000)) return answer({ pass: newPass() });
      const begun = await startVisit(dir, { campaign: campaignName(settings), preview });
      store.set(VISIT_COOKIE, begun.cookie, keep(VISIT_TTL_MS / 1000));
      visit = begun.visit;
    }
    // The button needs a code that works the moment it is tapped.
    const now = answerFor(visit, settings);
    const stale = visit.state === "RETRY_AVAILABLE" && !visit.film && visit.why !== "limit" && !now.ask;
    return visit.state === "CAMPAIGN_LOCKED" || stale ? withCode(visit) : answer(now);
  }

  if (body?.do === "ref") {
    // Once for each browser, and only for a word we made.
    if (!settings.referral || !isRef(campaignSecret(), body.r) || store.has("pas-ref")) return answer({});
    store.set("pas-ref", "1", keep(30 * 86_400));
    if (rateLimit(`campaign-ref:${clientIp(request)}`, 100, 60 * 60_000)) await countOne(dir, campaignName(settings), "referral");
    return answer({});
  }

  if (!found) {
    // A browser that keeps no cookies cannot take part, and a page can be older
    // than its visit. Both still get on without sharing.
    if (body?.do !== "skip") return fail(404);
    store.set(ACCESS_COOKIE, newAccess(settings), keep(settings.accessDays * 86_400));
    return answer({ pass: newPass() });
  }
  const visit = await catchUp(dir, found);
  switch (body?.do) {
    case "tapped":
      return answer(answerFor(await catchUp(dir, await noteVisit(dir, visit, "tapped")), settings));
    case "again":
      return withCode(visit);
    case "shared": {
      const moved = await moveVisit(dir, visit, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
      return done(moved) ? through(moved) : answer(answerFor(moved, settings), 409);
    }
    case "skip": {
      if (!answerFor(visit, settings).skip) return fail(403);
      const moved = await moveVisit(dir, visit, ["ACCESS_GRANTED_WITHOUT_SHARING"]);
      return done(moved) ? through(moved) : answer(answerFor(moved, settings), 409);
    }
    case "opened":
    case "made":
      if (done(visit)) await noteVisit(dir, visit, body.do);
      return answer({});
    default:
      return fail(400);
  }
}
