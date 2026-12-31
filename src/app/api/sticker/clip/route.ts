import type { NextRequest } from "next/server";
import { checkClip } from "@/lib/clip-check";
import { STATUS_CLIP_RULES, STATUS_MAX_BYTES } from "@/lib/status-clip";
import {
  CLIPS_PER_DAY,
  STICKER_CODE_TTL_MS,
  readBotStatus,
  saveClipCode,
  stickerCodeMessage,
  sweepStickerCodes,
  takeClipQuota,
} from "@/lib/sticker-codes";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// A finished Status clip, sent here only when the visitor asks to get it on
// WhatsApp. It waits under a one use code until our bot sends it to them in a
// private chat, or an hour passes, and is then deleted. The clip is the whole
// request body.
//
// proxy.ts skips this address, as it does for the sticker upload.

const fail = (status: number, error: string) => Response.json({ error }, { status });

// Whole clips are held in memory while they are checked, so only so many at once.
const MAX_AT_ONCE = 8;
let reading = 0;

/** The body, or null when it is over the limit. */
async function readBody(request: NextRequest): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > STATUS_MAX_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  if (!rateLimit(`status-clip:${ip}`, 15, 10 * 60_000)) {
    return fail(429, "Too many clips in a short time. Please wait a few minutes.");
  }
  const bot = readBotStatus();
  if (!bot?.number) return fail(503, "WhatsApp delivery is not working right now. Save the clip instead.");
  if (!request.body) return fail(400, "No clip was sent.");
  const tooLarge = "That clip is too large for WhatsApp.";
  if (Number(request.headers.get("content-length") || 0) > STATUS_MAX_BYTES) return fail(413, tooLarge);
  if (reading >= MAX_AT_ONCE) return fail(503, "Many people are sending clips right now. Try again in a minute.");

  reading++;
  try {
    let file: Buffer | null;
    try {
      file = await readBody(request);
    } catch {
      return fail(400, "The upload did not finish. Please try again.");
    }
    if (!file) return fail(413, tooLarge);
    const info = checkClip(file, STATUS_CLIP_RULES);
    if (!info) return fail(415, "That is not a clip made on this page.");

    const quota = await takeClipQuota(ip);
    if (!quota.ok) {
      return fail(429, `You can get ${CLIPS_PER_DAY} clips a day on WhatsApp. Save this one instead, or come back tomorrow.`);
    }
    try {
      const saved = await saveClipCode(file, info);
      if (saved) {
        // The bot clears unused clips too, but only while it is running.
        setTimeout(() => void sweepStickerCodes().catch(() => {}), STICKER_CODE_TTL_MS + 60_000).unref();
        const text = encodeURIComponent(stickerCodeMessage(saved.code));
        return Response.json({ chat: `https://wa.me/${bot.number}?text=${text}`, expiresAt: saved.expiresAt });
      }
    } catch (err) {
      console.error(`[status clip] could not store a clip: ${err instanceof Error ? err.message : "error"}`);
    }
    await quota.release();
    return fail(503, "WhatsApp delivery is busy right now. Try again soon, or save the clip.");
  } finally {
    reading--;
  }
}
