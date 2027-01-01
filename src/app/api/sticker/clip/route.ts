import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import type { NextRequest } from "next/server";
import { mayUseCompressor } from "@/lib/campaign";
import { checkClip } from "@/lib/clip-check";
import { STATUS_CLIP_RULES, STATUS_MAX_BYTES, STATUS_MAX_PARTS, cleanCaption } from "@/lib/status-clip";
import {
  STICKER_CODE_TTL_MS,
  clipUploadFolder,
  findClipCode,
  readBotStatus,
  roomForClips,
  saveClipCode,
  startClipUpload,
  stickerCodeMessage,
  storeClipPiece,
  sweepStickerCodes,
  takeClipQuota,
} from "@/lib/sticker-codes";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// A finished Status video, sent here only when the visitor asks to get it on
// WhatsApp. It comes in pieces, several at once: one connection alone is slow
// over a long way, and a phone that loses it sends one piece again and not the
// whole video.
//
//   PUT  ?set=<id>&parts=3                     before the first piece: is there room?
//   PUT  ?set=<id>&parts=3&part=1&at=2000000   a piece of part 1 from that byte on,
//                                              as the whole request body
//   POST ?set=<id>&parts=3                     all is sent: {"caption": "...", "made": "..."}
//
// made says how long the visitor's device took, and nothing about who it was.
//
// The first request also says &pass=<pass>, which the page was given when the
// compressor opened. While the campaign runs (src/lib/campaign.ts), a visitor it
// is for cannot start an upload without one.
//
// Pages opened before January 2027 send each part whole: no at, no first request.
//
// The answer to the POST is the address of our WhatsApp chat with a one use
// code typed in. The parts wait under it until our bot sends them in that
// private chat, or an hour passes, and are then deleted.
//
// proxy.ts skips this address, as it does for the sticker upload.

const fail = (status: number, error: string) => Response.json({ error }, { status });

const OUTDATED = "This page is out of date. Reload it and try again.";
const EXPIRED = "The upload took too long. Please try again.";
const BUSY = "WhatsApp delivery is busy right now. Try again soon, or save the video.";
const LOCKED = "Save your video, then reload this page to send it with WhatsApp.";

// Only so many pieces are written at once.
const MAX_AT_ONCE = 40;
let writing = 0;

/** What both steps need, or the answer that turns the visitor away. */
function open(request: NextRequest) {
  const ip = clientIp(request);
  // The heaviest video comes in about 90 pieces.
  if (!rateLimit(`status-clip:${ip}`, 1000, 10 * 60_000)) {
    return fail(429, "Too many videos in a short time. Please wait a few minutes.");
  }
  const number = readBotStatus()?.number;
  if (!number) return fail(503, "WhatsApp delivery is not working right now. Save the video instead.");
  const params = request.nextUrl.searchParams;
  const id = params.get("set") ?? "";
  const parts = Number(params.get("parts"));
  const folder = Number.isInteger(parts) && parts >= 1 && parts <= STATUS_MAX_PARTS ? clipUploadFolder(id, parts) : null;
  return folder ? { ip, number, id, parts, folder } : fail(400, OUTDATED);
}

/** The bot clears what is left over too, but only while it is running. */
const sweepLater = () => void setTimeout(() => void sweepStickerCodes().catch(() => {}), STICKER_CODE_TTL_MS + 60_000).unref();

/** Makes room for a new video. The answer that turns the visitor away when there is none. */
async function begin(request: NextRequest, ip: string, parts: number, folder: string): Promise<Response | null> {
  // Asked once: no later request can do anything without the folder made here.
  if (!(await mayUseCompressor(request, request.nextUrl.searchParams.get("pass")))) return fail(403, LOCKED);
  if (!(await startClipUpload(folder))) return null;
  const turnedAway = !(await roomForClips())
    ? BUSY
    : !(await takeClipQuota(ip, parts)).ok
      ? "Too many videos went to WhatsApp from your connection today. Save this one instead, or come back tomorrow."
      : null;
  if (turnedAway) {
    await fsp.rm(folder, { recursive: true, force: true });
    return fail(turnedAway === BUSY ? 503 : 429, turnedAway);
  }
  sweepLater();
  return null;
}

export async function PUT(request: NextRequest) {
  const upload = open(request);
  if (upload instanceof Response) return upload;
  const { ip, parts, folder } = upload;
  const params = request.nextUrl.searchParams;
  const part = Number(params.get("part") ?? 1);
  const at = Number(params.get("at") ?? 0);
  if (!Number.isInteger(part) || part < 1 || part > parts) return fail(400, OUTDATED);
  if (!Number.isInteger(at) || at < 0) return fail(400, OUTDATED);
  if (at + Number(request.headers.get("content-length") || 0) > STATUS_MAX_BYTES) return fail(413, OUTDATED);
  if (writing >= MAX_AT_ONCE) return fail(503, "Many people are sending videos right now. Try again in a minute.");

  writing++;
  try {
    if (part === 1 && !params.has("at")) {
      const turnedAway = await begin(request, ip, parts, folder);
      if (turnedAway) return turnedAway;
    }
    if (!params.has("part")) return Response.json({ ok: true });
    if (!request.body) return fail(400, OUTDATED);
    const piece = Readable.fromWeb(request.body as unknown as NodeWebStream<Uint8Array>);
    const stored = await storeClipPiece(folder, part, at, piece, STATUS_MAX_BYTES);
    return stored ? Response.json({ ok: true }) : fail(410, EXPIRED);
  } catch (err) {
    if (err instanceof RangeError) return fail(413, OUTDATED);
    console.error(`[status clip] could not store a piece: ${err instanceof Error ? err.message : "error"}`);
    return fail(503, "The upload did not finish. Please try again.");
  } finally {
    writing--;
  }
}

export async function POST(request: NextRequest) {
  const upload = open(request);
  if (upload instanceof Response) return upload;
  const { number, id, parts, folder } = upload;
  const length = Number(request.headers.get("content-length"));
  const body = length > 0 && length < 20_000 ? ((await request.json().catch(() => null)) as { caption?: unknown; made?: unknown } | null) : null;
  if (!body) return fail(400, OUTDATED);

  try {
    const clips = await Promise.all(
      Array.from({ length: parts }, (_, i) => checkClip(path.join(folder, `${i + 1}.mp4`), STATUS_CLIP_RULES)),
    );
    const ready = clips.filter((clip) => clip !== null);
    const saved =
      ready.length === parts
        ? await saveClipCode(id, { caption: cleanCaption(body.caption), clips: ready })
        : await findClipCode(id);
    if (!saved) return fs.existsSync(folder) ? fail(415, "That is not a clip made on this page.") : fail(410, EXPIRED);
    sweepLater();
    if (typeof body.made === "string" && /^[\w ,.-]{1,200}$/.test(body.made)) console.log(`[status clip] ${body.made}`);
    const text = encodeURIComponent(stickerCodeMessage(saved.code));
    return Response.json({ chat: `https://wa.me/${number}?text=${text}`, expiresAt: saved.expiresAt });
  } catch (err) {
    console.error(`[status clip] could not give a code: ${err instanceof Error ? err.message : "error"}`);
    return fail(503, BUSY);
  }
}
