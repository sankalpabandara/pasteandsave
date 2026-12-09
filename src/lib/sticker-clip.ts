// The sound sticker maker's one job on the server: cut a few seconds out of a
// video and make them the shape WhatsApp's sticker maker wants, with the
// sound kept. Kept free of imports so the tests can load it directly.
//
// WhatsApp stickers are 512 by 512. Its own sticker maker (Android beta,
// rolling out since 25 November 2026) takes a video from the phone and can
// keep that video's sound, so a short square MP4 with AAC audio is the most
// useful thing to hand back: it opens in the gallery, plays everywhere, and
// is accepted by the sticker maker as it is.

export const STICKER_SIZE = 512;
export const STICKER_MIN_SECONDS = 1;
export const STICKER_MAX_SECONDS = 10;
export const STICKER_DEFAULT_SECONDS = 6;

// A phone clip of half a minute in 1080p is around 50 MB. Anything far past
// this is a long recording, better cut on the phone first or sent as a link.
export const STICKER_UPLOAD_MAX_BYTES = 80 * 1024 * 1024;

// A voice recording or audio file for the dub is small: ten seconds of speech
// is well under 1 MB, and a ten second music file is a few. Anything past this
// is not a clip of a few seconds.
export const DUB_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
// The dub is cut to this once it is sent, a little over the longest clip.
export const DUB_MAX_SECONDS = STICKER_MAX_SECONDS + 1;
// What a dub's id looks like. Made by the server; anything else is refused.
export const DUB_ID_PATTERN = /^[0-9a-f]{32}$/;

// The furthest into a video a clip may start: a twelve hour stream, generously.
const MAX_START_SECONDS = 12 * 60 * 60;

export type StickerClip = {
  /** Seconds into the video where the clip begins. */
  start: number;
  /** How long the clip runs, in seconds. */
  length: number;
  /** Crop a square out of the picture, or keep its whole shape. */
  square: boolean;
  /**
   * Where that square sits along the picture's longer side, from 0 (the top,
   * or the left of a wide video) to 1 (the bottom, or the right). Left out
   * for the middle, which is where it sits unless the visitor moved it.
   */
  cropAt?: number;
  /**
   * A voice recording or audio file the visitor sent first (see sticker-dubs),
   * put on the clip in place of its own sound. Left out for the clip's own.
   */
  dub?: string;
  /** With a dub: keep the clip's own sound quietly under it. */
  keepOriginal?: boolean;
};

function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return NaN;
}

function toBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return null;
}

/**
 * The clip settings a visitor sent, or null when any of them is out of range.
 * The numbers end up as ffmpeg arguments, so they are rebuilt from scratch
 * here rather than passed along as given.
 */
export function parseClip(raw: unknown): StickerClip | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const start = toNumber(r.start);
  const length = toNumber(r.length);
  const square = toBool(r.square);
  const cropAt = r.cropAt === undefined || r.cropAt === null ? 0.5 : toNumber(r.cropAt);
  if (!Number.isFinite(start) || start < 0 || start > MAX_START_SECONDS) return null;
  if (!Number.isFinite(length) || length < STICKER_MIN_SECONDS || length > STICKER_MAX_SECONDS) return null;
  if (square === null) return null;
  if (!Number.isFinite(cropAt) || cropAt < 0 || cropAt > 1) return null;
  // The dub's id is looked up on the server later, but it is still checked
  // here, so nothing but the id the server made can reach that lookup.
  const rawDub = r.dub === undefined || r.dub === null || r.dub === "" ? undefined : r.dub;
  if (rawDub !== undefined && (typeof rawDub !== "string" || !DUB_ID_PATTERN.test(rawDub))) return null;
  const dub = rawDub as string | undefined;
  const keep = r.keepOriginal === undefined || r.keepOriginal === null ? false : toBool(r.keepOriginal);
  if (keep === null) return null;
  const clip: StickerClip = {
    start: Math.round(start * 100) / 100,
    length: Math.round(length * 100) / 100,
    square,
  };
  const at = Math.round(cropAt * 1000) / 1000;
  if (square && at !== 0.5) clip.cropAt = at;
  if (dub) {
    clip.dub = dub;
    if (keep) clip.keepOriginal = true;
  }
  return clip;
}

/** The same settings read from an address's query string (the upload sends them there). */
export function clipFromQuery(params: URLSearchParams): StickerClip | null {
  return parseClip({
    start: params.get("start") ?? undefined,
    length: params.get("length") ?? undefined,
    square: params.get("square") ?? undefined,
    cropAt: params.get("crop") ?? undefined,
    dub: params.get("dub") ?? undefined,
    keepOriginal: params.get("keep") ?? undefined,
  });
}

/**
 * ffmpeg's arguments for one clip. Run without a shell, so nothing here is
 * ever read as a command; the paths are the job's own.
 *
 * Seeking before the input is fast and, because the picture is encoded
 * again, still lands on the exact frame asked for. A video with no sound
 * still makes a clip (the "?" on the audio map), and one with no picture
 * fails, which is the right answer for an audio file sent by mistake.
 */
export function clipArgs(input: string, output: string, clip: StickerClip): string[] {
  const size = STICKER_SIZE;
  // Where the square is cut from: the middle unless it was moved. Only one
  // of the two offsets is ever more than 0, the one along the longer side.
  const at = clip.cropAt ?? 0.5;
  const offset = at === 0.5 ? "" : `:(iw-ow)*${at}:(ih-oh)*${at}`;
  const shape = clip.square
    ? // A square of the frame, then scaled to the sticker size.
      `crop=min(iw\\,ih):min(iw\\,ih)${offset},scale=${size}:${size}`
    : // The whole frame, its longer side made the sticker size.
      `scale=if(gt(iw\\,ih)\\,${size}\\,-2):if(gt(iw\\,ih)\\,-2\\,${size})`;
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-ss",
    String(clip.start),
    "-t",
    String(clip.length),
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    `${shape},setsar=1,fps=30`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ac",
    "2",
    "-map_metadata",
    "-1",
    "-movflags",
    "+faststart",
    "-y",
    output,
  ];
}

/** The name the finished clip is saved under, from the video's title. */
export function stickerFilename(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|]+/g, "_").trim().slice(0, 100) || "clip";
  return `${clean} sticker.mp4`;
}

// What our WhatsApp bot sends: an animated WebP for the picture and a
// separate Ogg Opus file for the sound, both made from the finished clip.
// WhatsApp keeps the two apart; the bot links them in the message itself.

/**
 * Quality and frame rate tried in turn until the WebP is small enough. The
 * first step fits a six second clip in about 340 KB; the later ones are for
 * busy ten second clips.
 */
export const WEBP_LADDER: ReadonlyArray<{ quality: number; fps: number }> = [
  { quality: 60, fps: 15 },
  { quality: 45, fps: 12 },
  { quality: 30, fps: 12 },
  { quality: 20, fps: 10 },
];

/** Past about 1 MB an animated sticker stops playing on some phones. */
export const WEBP_MAX_BYTES = 900 * 1024;

/**
 * ffmpeg's arguments for the sticker picture: a looping animated WebP,
 * 512 square. A clip that kept its own shape is centred on a clear square,
 * so it shows as it is instead of being stretched.
 */
export function webpArgs(input: string, output: string, step: { quality: number; fps: number }): string[] {
  const size = STICKER_SIZE;
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-i",
    input,
    "-map",
    "0:v:0",
    "-an",
    "-vf",
    `fps=${step.fps},scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,` +
      `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "0",
    "-q:v",
    String(step.quality),
    // Level 2 took a six second clip from 4.0 to 2.8 seconds on our server
    // (4 December 2026) for a file about 6% larger; the size ladder above
    // still keeps it under the limit.
    "-compression_level",
    "2",
    "-loop",
    "0",
    "-map_metadata",
    "-1",
    "-f",
    "webp",
    "-y",
    output,
  ];
}

/**
 * ffmpeg's arguments for the sticker sound, in two runs: the clip's sound to
 * stereo Opus first, then that to mono Opus at 32 kbps. Going straight to
 * mono in one run makes phones say "Couldn't play sticker sound"; the second
 * run is what WhatsApp's own app produces. The sound ends a tenth of a
 * second before the picture, which absorbs the padding Opus adds at the end.
 */
export function opusArgs(input: string, middle: string, output: string, seconds: number): [string[], string[]] {
  const common = ["-hide_banner", "-loglevel", "error", "-nostdin"];
  const first = [
    ...common,
    "-i",
    input,
    "-map",
    "0:a:0",
    "-vn",
    "-ac",
    "2",
    "-ar",
    "48000",
    "-c:a",
    "libopus",
    "-b:a",
    "64k",
    "-map_metadata",
    "-1",
    "-f",
    "ogg",
    "-y",
    middle,
  ];
  const second = [
    ...common,
    "-i",
    middle,
    "-t",
    String(Math.max(0.5, Math.round((seconds - 0.1) * 100) / 100)),
    "-ac",
    "1",
    "-ar",
    "48000",
    "-c:a",
    "libopus",
    "-b:a",
    "32k",
    "-map_metadata",
    "-1",
    "-f",
    "ogg",
    "-y",
    output,
  ];
  return [first, second];
}

// The dub: a voice recording or audio file put on a finished clip.

/**
 * ffmpeg's arguments for turning what the visitor sent into the dub itself:
 * mono, 48 kHz, plain WAV, at most DUB_MAX_SECONDS long. Phones record in
 * different containers (WebM, MP4, Ogg) and people choose files in many more,
 * so everything is read once here and the rest of the work only ever sees WAV.
 * A quiet voice is lifted a little and a loud one kept from clipping. A file
 * with a picture has the picture dropped; one with no sound at all fails.
 */
export function dubNormalizeArgs(input: string, output: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-t",
    String(DUB_MAX_SECONDS),
    "-i",
    input,
    "-map",
    "0:a:0",
    "-vn",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-af",
    "highpass=f=80,dynaudnorm=f=150:g=7,alimiter=limit=0.97",
    "-c:a",
    "pcm_s16le",
    "-map_metadata",
    "-1",
    "-f",
    "wav",
    "-y",
    output,
  ];
}

/**
 * ffmpeg's arguments for putting the dub on a finished clip. The picture is
 * copied as it is, so this takes a fraction of a second. The dub starts with
 * the clip and is cut where the clip ends.
 *
 * keepOriginal mixes the clip's own sound in quietly under the voice. That
 * needs the clip to have sound; for one that has none it fails, and the caller
 * tries again without keepOriginal.
 */
export function dubArgs(clipPath: string, dubPath: string, output: string, seconds: number, keepOriginal: boolean): string[] {
  const mixed =
    "[0:a]volume=0.25[own];[1:a]aresample=48000[voice];[own][voice]amix=inputs=2:duration=first:normalize=0:dropout_transition=0,alimiter=limit=0.97[a]";
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-i",
    clipPath,
    "-i",
    dubPath,
    ...(keepOriginal ? ["-filter_complex", mixed, "-map", "0:v:0", "-map", "[a]"] : ["-map", "0:v:0", "-map", "1:a:0"]),
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ac",
    "2",
    "-t",
    String(seconds),
    "-map_metadata",
    "-1",
    "-movflags",
    "+faststart",
    "-y",
    output,
  ];
}
