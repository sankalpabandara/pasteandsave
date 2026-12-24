import type { NextRequest } from "next/server";
import { startFileJob, startJob, type ClaimedDub } from "@/lib/jobs";
import { peekDub, takeDub } from "@/lib/sticker-dubs";
import fsp from "node:fs/promises";
import { photoIndexOf, photosFor } from "@/lib/x-photos";
import { isSafeUrl, isValidFormatId, usesProxy } from "@/lib/ytdlp";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { BusyError, VisitorBusyError } from "@/lib/concurrency";
import { logEvent, readEvents } from "@/lib/analytics";
import { connectionBytesSince } from "@/lib/admin-stats";
import { peekExtractorKey } from "@/lib/info-cache";
import { proxyBudgetOk } from "@/lib/proxy-budget";
import { resolveLink } from "@/lib/resolve-link";
import { rememberedEmbed } from "@/lib/page-embeds";
import { tiktokVideoAddress } from "@/lib/tiktok-photos";
import { parseClip } from "@/lib/sticker-clip";
import { SUNO_NOTICE, lookUpSuno, sunoRef } from "@/lib/suno";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!rateLimit(`jobs:${clientIp(request)}`, 12, 60_000)) {
    return Response.json(
      { error: "Too many downloads. Please slow down." },
      { status: 429 },
    );
  }

  let body: {
    url?: string;
    mode?: "video" | "audio";
    formatId?: string;
    title?: string;
    hasAudio?: boolean;
    audioFormat?: string;
    bitrate?: number;
    clip?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const url = body.url?.trim();
  const mode = body.mode;
  const title = body.title?.trim() || "download";

  if (!url || !isSafeUrl(url)) {
    return Response.json({ error: "Invalid or unsupported link." }, { status: 400 });
  }
  // Same resolution the lookup did, so the cached extractor output is found
  // under the same key rather than being fetched a second time, and so a share
  // link pressed straight through to download behaves like any other address.
  const resolved = (await resolveLink(url)) ?? url;
  // A page with a player in it was turned into the player's address at lookup.
  const target = rememberedEmbed(resolved) ?? resolved;
  // A TikTok slideshow's photos are kept under its /photo/ address; its
  // soundtrack is only readable at the /video/ one. A Suno song's one photo
  // is its cover art.
  const isSuno = sunoRef(target) !== null;
  const photoSite = isSuno ? "Suno" : tiktokVideoAddress(target) ? "TikTok" : "Twitter";

  if (mode !== "video" && mode !== "audio") {
    return Response.json({ error: "Invalid mode." }, { status: 400 });
  }
  if (mode === "video" && (!body.formatId || !isValidFormatId(body.formatId))) {
    return Response.json({ error: "Invalid format." }, { status: 400 });
  }

  // The sound sticker maker asks for a few seconds of a video, not all of it.
  // Those numbers become ffmpeg arguments, so parseClip rebuilds them.
  const clip = body.clip === undefined ? undefined : parseClip(body.clip);
  if (clip === null || (clip && mode !== "video")) {
    return Response.json({ error: "Invalid clip settings." }, { status: 400 });
  }

  // The visitor's own voice for the clip, sent first and named by its id.
  if (clip?.dub && !peekDub(clip.dub, clientIp(request))) {
    return Response.json(
      { error: "Your voice recording ran out of time. Record it again.", code: "DUB_EXPIRED" },
      { status: 410 },
    );
  }

  // Both of these end up as yt-dlp arguments, so neither is taken on trust:
  // only the exact values the picker offers are accepted.
  const audioFormat = body.audioFormat === "m4a" ? "m4a" : "mp3";
  const ALLOWED_BITRATES = [320, 256, 128, 96, 64];
  const bitrate =
    typeof body.bitrate === "number" && ALLOWED_BITRATES.includes(body.bitrate)
      ? body.bitrate
      : null;

  // A photo from an X post or a TikTok slideshow, listed at lookup because
  // yt-dlp reads neither. Saved straight from the image host the lookup
  // checked (pbs.twimg.com, or TikTok's tiktokcdn hosts).
  const photoIndex = mode === "video" ? photoIndexOf(body.formatId) : null;
  if (photoIndex !== null) {
    if (clip) {
      return Response.json({ error: "A photo has no sound to make a sticker clip from." }, { status: 400 });
    }
    let photo = photosFor(target)?.[photoIndex - 1];
    // A Suno cover is asked for again rather than sent back as expired: the
    // lookup's memory lasts an hour, and one cheap answer from Suno's clip API
    // names the same checked picture (see src/lib/suno.ts).
    if (!photo && isSuno && photoIndex === 1) {
      const found = await lookUpSuno(target);
      if (found.ok && found.song.coverUrl) {
        photo = { url: found.song.coverUrl, width: null, height: null, ext: /\.png$/i.test(found.song.coverUrl) ? "png" : "jpg" };
      }
    }
    if (!photo) {
      return Response.json(
        { error: "That photo link has expired. Paste the post again to get a fresh one." },
        { status: 410 },
      );
    }
    try {
      const id = startFileJob({
        owner: clientIp(request),
        url: photo.url,
        title: isSuno ? `${title} cover` : photoIndex > 1 ? `${title} ${photoIndex}` : title,
        ext: photo.ext,
        site: photoSite,
      });
      void logEvent({ type: "download", mode: "video", site: photoSite, proxied: false });
      return Response.json({ jobId: id });
    } catch (err) {
      if (err instanceof VisitorBusyError) return Response.json({ error: err.message }, { status: 429 });
      if (err instanceof BusyError) return Response.json({ error: err.message }, { status: 503 });
      console.error("start photo job error", err);
      return Response.json({ error: "Couldn't start the download." }, { status: 500 });
    }
  }

  // Suno locks song audio (see src/lib/suno.ts), and yt-dlp has no Suno
  // extractor, so there is nothing to run for anything but the cover.
  if (isSuno) {
    return Response.json({ error: SUNO_NOTICE, code: "SUNO_AUDIO_LOCKED" }, { status: 400 });
  }

  // Only downloads through the connection YTDLP_PROXY names count against the
  // daily ceiling, when one is set; everything that works direct is never
  // limited.
  const proxied = usesProxy(target);
  if (proxied && !(await proxyBudgetOk(async (since) => connectionBytesSince(await readEvents(), since)))) {
    return Response.json(
      {
        error:
          "YouTube has hit today's download limit here. It resets tomorrow. Everything else still works now.",
      },
      { status: 429 },
    );
  }

  const owner = clientIp(request);
  let dub: ClaimedDub | undefined;
  if (clip?.dub) {
    dub = takeDub(clip.dub, owner) ?? undefined;
    if (!dub) {
      return Response.json(
        { error: "Your voice recording ran out of time. Record it again.", code: "DUB_EXPIRED" },
        { status: 410 },
      );
    }
  }
  try {
    const id =
      mode === "video"
        ? startJob({
            owner,
            mode: "video",
            url: target,
            formatId: body.formatId!,
            title,
            hasAudio: body.hasAudio === true,
            clip,
            dub,
          })
        : startJob({ owner, mode: "audio", url: tiktokVideoAddress(target) ?? target, title, audioFormat, bitrate });
    // The lookup a moment ago already named the platform, so reuse its answer
    // rather than guessing from the hostname; a miss just leaves it unlabelled.
    void logEvent({
      type: "download",
      mode,
      site: peekExtractorKey(target) ?? undefined,
      proxied,
    });
    return Response.json({ jobId: id });
  } catch (err) {
    if (dub) void fsp.rm(dub.dir, { recursive: true, force: true }).catch(() => {});
    if (err instanceof VisitorBusyError) {
      return Response.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof BusyError) {
      return Response.json({ error: err.message }, { status: 503 });
    }
    console.error("start job error", err);
    return Response.json({ error: "Couldn't start the download." }, { status: 500 });
  }
}
