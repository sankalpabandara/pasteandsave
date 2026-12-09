import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import type { NextRequest } from "next/server";
import { startUploadClipJob, type ClaimedDub } from "@/lib/jobs";
import { peekDub, takeDub } from "@/lib/sticker-dubs";
import { STICKER_UPLOAD_MAX_BYTES, clipFromQuery } from "@/lib/sticker-clip";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { BusyError, VisitorBusyError } from "@/lib/concurrency";
import { logEvent } from "@/lib/analytics";

export const runtime = "nodejs";

// A video sent from the visitor's own phone or computer, for the sound
// sticker maker. The file is the whole request body (no form encoding), and
// the clip settings ride in the query string, so the body can be streamed to
// disk as it arrives instead of being held in memory.
//
// proxy.ts skips this address: a proxy keeps a copy of every request body up
// to 10 MB and cuts off anything longer, which would cut a video in half.

const MAX_MB = Math.round(STICKER_UPLOAD_MAX_BYTES / (1024 * 1024));

class TooLarge extends Error {}

// Named like the job folders, so a folder left behind by a crash is found and
// cleared by the same hourly sweep (sweepOrphanedTmpDirs in jobs.ts).
const UPLOAD_PREFIX = "pasteandsave-upload-";

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  if (!rateLimit(`sticker-upload:${ip}`, 6, 10 * 60_000)) {
    return Response.json(
      { error: "Too many videos in a short time. Please wait a few minutes and try again." },
      { status: 429 },
    );
  }

  const params = request.nextUrl.searchParams;
  const clip = clipFromQuery(params);
  if (!clip) {
    return Response.json({ error: "Invalid clip settings." }, { status: 400 });
  }
  // A voice to dub over the clip was sent first and is named by its id. Looked
  // for before the video is read, so a recording that ran out of time is told
  // at once rather than after the whole upload.
  if (clip.dub && !peekDub(clip.dub, ip)) {
    return Response.json(
      { error: "Your voice recording ran out of time. Record it again.", code: "DUB_EXPIRED" },
      { status: 410 },
    );
  }
  // The file's own name, without its extension, names the finished clip.
  const title =
    (params.get("name") ?? "")
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[^\p{L}\p{N} _.()]+/gu, " ")
      .trim()
      .slice(0, 80) || "clip";

  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (type && !type.startsWith("video/") && type !== "application/octet-stream") {
    return Response.json({ error: "That file is not a video. Choose a video file." }, { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > STICKER_UPLOAD_MAX_BYTES) {
    return Response.json(
      { error: `That video is larger than ${MAX_MB} MB. Trim it on your phone first, or paste a link instead.` },
      { status: 413 },
    );
  }
  if (!request.body) {
    return Response.json({ error: "No video was sent." }, { status: 400 });
  }

  let dir: string;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), UPLOAD_PREFIX));
  } catch (err) {
    console.error(`[sticker upload] no temp folder: ${err instanceof Error ? err.message : "error"}`);
    return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
  const removeDir = () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  const file = path.join(dir, "video");

  // Counted as it streams, so a body that never declared its length still
  // cannot grow past the limit.
  let received = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      received += chunk.length;
      if (received > STICKER_UPLOAD_MAX_BYTES) done(new TooLarge());
      else done(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(request.body as unknown as NodeWebStream<Uint8Array>),
      limit,
      fs.createWriteStream(file),
    );
  } catch (err) {
    await removeDir();
    if (err instanceof TooLarge) {
      return Response.json(
        { error: `That video is larger than ${MAX_MB} MB. Trim it on your phone first, or paste a link instead.` },
        { status: 413 },
      );
    }
    return Response.json({ error: "The upload did not finish. Please try again." }, { status: 400 });
  }
  if (received === 0) {
    await removeDir();
    return Response.json({ error: "No video was sent." }, { status: 400 });
  }

  let dub: ClaimedDub | undefined;
  if (clip.dub) {
    dub = takeDub(clip.dub, ip) ?? undefined;
    if (!dub) {
      await removeDir();
      return Response.json(
        { error: "Your voice recording ran out of time. Record it again.", code: "DUB_EXPIRED" },
        { status: 410 },
      );
    }
  }

  try {
    const jobId = await startUploadClipJob({ owner: ip, inputPath: file, title, clip, dub });
    void logEvent({ type: "download", mode: "video", site: "Sticker upload", proxied: false });
    return Response.json({ jobId });
  } catch (err) {
    if (dub) void fsp.rm(dub.dir, { recursive: true, force: true }).catch(() => {});
    if (err instanceof VisitorBusyError) return Response.json({ error: err.message }, { status: 429 });
    if (err instanceof BusyError) return Response.json({ error: err.message }, { status: 503 });
    console.error(`[sticker upload] start failed: ${err instanceof Error ? err.message : "error"}`);
    return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  } finally {
    // The video was moved into the job's own folder; this one is empty now,
    // or still holds the video if the job never started.
    await removeDir();
  }
}
