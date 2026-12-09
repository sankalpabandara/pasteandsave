import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import type { NextRequest } from "next/server";
import { makeDubWav } from "@/lib/jobs";
import { DUB_UPLOAD_MAX_BYTES } from "@/lib/sticker-clip";
import { dubWorkDir, registerDub } from "@/lib/sticker-dubs";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// A voice for the sound sticker maker's dub: a recording made on the page, or
// an audio file the visitor chose. It is the whole request body, like the
// video upload. It is read once here, checked, and made into a short mono WAV;
// the page gets back an id, and the sticker job later puts that voice on the
// clip. A bad file is reported now, before any video is sent.

const MAX_MB = Math.round(DUB_UPLOAD_MAX_BYTES / (1024 * 1024));

// A 48 kHz mono 16 bit WAV runs at 96,000 bytes a second, plus a 44 byte header.
const WAV_BYTES_PER_SECOND = 96_000;
// Under about a quarter of a second there is nothing to hear.
const MIN_WAV_BYTES = 44 + WAV_BYTES_PER_SECOND / 4;

class TooLarge extends Error {}

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  if (!rateLimit(`sticker-dub:${ip}`, 12, 10 * 60_000)) {
    return Response.json({ error: "Too many recordings in a short time. Please wait a few minutes." }, { status: 429 });
  }

  // Recordings arrive as audio/webm, audio/mp4 or audio/ogg, and a phone may
  // label a recording video/webm or video/mp4. Files chosen on a device can be
  // sent with no type at all.
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (type && !type.startsWith("audio/") && !type.startsWith("video/") && type !== "application/octet-stream") {
    return Response.json({ error: "That is not an audio file. Choose a recording or an audio file." }, { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > DUB_UPLOAD_MAX_BYTES) {
    return Response.json({ error: `That file is larger than ${MAX_MB} MB. Choose a shorter one.` }, { status: 413 });
  }
  if (!request.body) {
    return Response.json({ error: "No recording was sent." }, { status: 400 });
  }

  let dir: string;
  try {
    dir = dubWorkDir(os.tmpdir());
  } catch (err) {
    console.error(`[sticker dub] no temp folder: ${err instanceof Error ? err.message : "error"}`);
    return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
  const removeDir = () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  const input = path.join(dir, "input");
  const wav = path.join(dir, "voice.wav");

  let received = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      received += chunk.length;
      if (received > DUB_UPLOAD_MAX_BYTES) done(new TooLarge());
      else done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(request.body as unknown as NodeWebStream<Uint8Array>), limit, fs.createWriteStream(input));
  } catch (err) {
    await removeDir();
    if (err instanceof TooLarge) {
      return Response.json({ error: `That file is larger than ${MAX_MB} MB. Choose a shorter one.` }, { status: 413 });
    }
    return Response.json({ error: "The upload did not finish. Please try again." }, { status: 400 });
  }
  if (received === 0) {
    await removeDir();
    return Response.json({ error: "No recording was sent." }, { status: 400 });
  }

  const made = await makeDubWav(input, wav);
  await fsp.rm(input, { force: true }).catch(() => {});
  let size = 0;
  if (made) {
    try {
      size = (await fsp.stat(wav)).size;
    } catch {
      size = 0;
    }
  }
  if (!made || size < MIN_WAV_BYTES) {
    await removeDir();
    return Response.json(
      { error: "That recording has no sound in it, or is too short. Record it again, or choose another file." },
      { status: 422 },
    );
  }

  const id = registerDub(ip, dir, wav);
  if (!id) {
    await removeDir();
    return Response.json({ error: "Too many recordings are waiting. Make your sticker first, or try again in a few minutes." }, { status: 429 });
  }
  const seconds = Math.round(((size - 44) / WAV_BYTES_PER_SECOND) * 10) / 10;
  return Response.json({ id, seconds });
}
