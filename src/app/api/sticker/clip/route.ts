import { randomBytes } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import type { NextRequest } from "next/server";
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
  sweepStickerCodes,
  takeClipQuota,
} from "@/lib/sticker-codes";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// A finished Status video, sent here only when the visitor asks to get it on
// WhatsApp:
//
//   PUT  ?set=<id>&parts=3&part=1   one part, as the whole request body
//   POST ?set=<id>&parts=3          all parts are sent: {"caption": "..."}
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

// Only so many uploads are written at once.
const MAX_AT_ONCE = 8;
let writing = 0;

/** What both steps need, or the answer that turns the visitor away. */
function open(request: NextRequest) {
  const ip = clientIp(request);
  if (!rateLimit(`status-clip:${ip}`, 80, 10 * 60_000)) {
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

export async function PUT(request: NextRequest) {
  const upload = open(request);
  if (upload instanceof Response) return upload;
  const { ip, parts, folder } = upload;
  const part = Number(request.nextUrl.searchParams.get("part"));
  if (!Number.isInteger(part) || part < 1 || part > parts || !request.body) return fail(400, OUTDATED);
  if (Number(request.headers.get("content-length") || 0) > STATUS_MAX_BYTES) return fail(413, OUTDATED);
  if (writing >= MAX_AT_ONCE) return fail(503, "Many people are sending videos right now. Try again in a minute.");

  writing++;
  const temp = path.join(folder, `${part}.${randomBytes(4).toString("hex")}.partial`);
  try {
    if (part === 1 && (await startClipUpload(folder))) {
      const turnedAway = !(await roomForClips())
        ? BUSY
        : !(await takeClipQuota(ip, parts)).ok
          ? "Too many videos went to WhatsApp from your connection today. Save this one instead, or come back tomorrow."
          : null;
      if (turnedAway) {
        await fsp.rmdir(folder);
        return fail(turnedAway === BUSY ? 503 : 429, turnedAway);
      }
      sweepLater();
    }
    if (!fs.existsSync(folder)) return fail(410, EXPIRED);

    // Counted as it streams: a body need not say how long it is.
    let size = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > STATUS_MAX_BYTES ? new Error("too large") : null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(request.body as unknown as NodeWebStream<Uint8Array>),
        limit,
        fs.createWriteStream(temp),
      );
    } catch {
      return fail(400, "The upload did not finish. Please try again.");
    }
    if (!fs.existsSync(temp)) return fail(410, EXPIRED);
    if (!(await checkClip(temp, STATUS_CLIP_RULES))) return fail(415, "That is not a clip made on this page.");
    await fsp.rename(temp, path.join(folder, `${part}.mp4`));
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`[status clip] could not store a part: ${err instanceof Error ? err.message : "error"}`);
    return fail(503, BUSY);
  } finally {
    writing--;
    await fsp.rm(temp, { force: true }).catch(() => {});
  }
}

export async function POST(request: NextRequest) {
  const upload = open(request);
  if (upload instanceof Response) return upload;
  const { number, id, parts, folder } = upload;
  const length = Number(request.headers.get("content-length"));
  const body = length > 0 && length < 20_000 ? ((await request.json().catch(() => null)) as { caption?: unknown } | null) : null;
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
    if (!saved) return fail(410, EXPIRED);
    sweepLater();
    const text = encodeURIComponent(stickerCodeMessage(saved.code));
    return Response.json({ chat: `https://wa.me/${number}?text=${text}`, expiresAt: saved.expiresAt });
  } catch (err) {
    console.error(`[status clip] could not give a code: ${err instanceof Error ? err.message : "error"}`);
    return fail(503, BUSY);
  }
}
