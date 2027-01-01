// The rules for a WhatsApp Status clip: its size, how a long video is cut into
// parts, how many bits each part may spend, and the square pixel tag. Kept free
// of imports so the tests can load it directly.
//
// What WhatsApp leaves alone when a clip it already has is forwarded to Status,
// as seen on real phones:
//   StatusDrop (github.com/Shamanthnp1/WAstatus), December 2026: 1152x1920 with
//     the square pixel tag came through on a phone that made 1080x1920 smaller.
//   StatusClear (github.com/Conqueror102/StatusClear), December 2026: 1080x1920
//     at 6.3 Mbps came through byte for byte. Its parts weigh up to 60 MB.
//   Our own test, 1 January 2027: on one phone all five clips came through byte
//     for byte, 1152 wide at 6, 9 and 13 Mbps and 1080 wide at 6 and 13.5. The
//     heaviest had 37 MB.
// Hence 1152 wide as the suggested size, and 1080 wide only for visitors who
// ask for the most. None of it is promised by WhatsApp.

/** max is called Highest on the page. */
export type StatusQuality = "max" | "1080" | "720";
/** codecs: H.264 profiles in order of quality, for devices that lack the best. */
export type StatusPreset = { width: number; height: number; maxKbps: number; codecs: string[] };

const HD_CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42e02a"];
// Measured on a drone film, a camera clip and a film with fast cuts: at 9 Mbps
// every picture checked got 99.9 of 100 or more on a phone screen (VMAF's phone
// model), at 6 Mbps the worst got 96. At 14 Mbps the strict score for a large
// screen is 97 to 99.
export const STATUS_PRESETS: Record<StatusQuality, StatusPreset> = {
  max: { width: 1080, height: 1920, maxKbps: 14000, codecs: HD_CODECS },
  "1080": { width: 1152, height: 1920, maxKbps: 9000, codecs: HD_CODECS },
  "720": { width: 720, height: 1280, maxKbps: 3000, codecs: ["avc1.64001f", "avc1.4d001f", "avc1.42e01f"] },
};
/** The suggested length first. */
export const STATUS_PART_SECONDS = [60, 30] as const;
export type StatusPartSeconds = (typeof STATUS_PART_SECONDS)[number];
export const STATUS_FPS = 30;
export const STATUS_AUDIO_KBPS = 128;
export const STATUS_MAX_BYTES = 50 * 1000 * 1000;
/** All parts of one video together. More would fill the memory of a small phone. */
export const STATUS_MAX_TOTAL_BYTES = 250 * 1000 * 1000;
export const STATUS_MAX_SECONDS = 300;
export const STATUS_MAX_PARTS = STATUS_MAX_SECONDS / Math.min(...STATUS_PART_SECONDS);
/** How much longer than asked a part may be, so that no tiny one is left over. */
const SPARE_SECONDS = 2;

/** What an uploaded clip must keep to (see clip-check.ts). A second over covers rounding. */
export const STATUS_CLIP_RULES = {
  maxBytes: STATUS_MAX_BYTES,
  maxSeconds: Math.max(...STATUS_PART_SECONDS) + SPARE_SECONDS + 1,
  sizes: Object.values(STATUS_PRESETS),
};

/** The longest caption we take along. */
export const STATUS_CAPTION_MAX = 700;

/**
 * A caption as it is sent: no hidden control characters, no run of empty lines,
 * and short enough, without cutting an emoji in half.
 */
export function cleanCaption(text: unknown): string {
  if (typeof text !== "string") return "";
  const plain = text
    .slice(0, STATUS_CAPTION_MAX * 8)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return [...plain].slice(0, STATUS_CAPTION_MAX).join("").trim();
}

/** Where the video's picture sits in the clip. Every number is even. */
export type PicturePlace = { left: number; top: number; width: number; height: number };

/**
 * The whole picture, as large as it fits, never cut or stretched, black around
 * it. A picture that would grow by a tenth or less keeps its own size: its
 * pixels then go in exactly as they are, and growing would only soften them.
 * That covers every ordinary upright phone video (1080x1920 in 1152x1920).
 */
export function placePicture(preset: { width: number; height: number }, width: number, height: number): PicturePlace {
  const fit = Math.min(preset.width / width, preset.height / height);
  const scale = fit >= 1 && fit <= 1.1 ? 1 : fit;
  const even = (n: number, most: number) => Math.max(2, Math.min(most, 2 * Math.round((n * scale) / 2)));
  const w = even(width, preset.width);
  const h = even(height, preset.height);
  return { left: 2 * Math.floor((preset.width - w) / 4), top: 2 * Math.floor((preset.height - h) / 4), width: w, height: h };
}

/**
 * The preset for a video of this shape. Highest is as wide as an upright phone
 * video, so no strips are left beside it. A picture that comes out wider than
 * that gets the wider clip, which shows more of its detail.
 */
export function clipPreset(quality: StatusQuality, width: number, height: number): StatusPreset {
  const preset = STATUS_PRESETS[quality];
  const wide = STATUS_PRESETS["1080"];
  const wider = quality === "max" && placePicture(wide, width, height).width > preset.width;
  return wider ? { ...preset, width: wide.width } : preset;
}

/**
 * The clip's pictures a second. Up to 30 the video's own speed is kept, since
 * making 24 or 25 into 30 repeats pictures and looks jerky. Faster ones drop
 * evenly to 30, or to 25 where the video counts in fifties.
 */
export function clipRate(fps: number): number {
  const known = [23.976, 24, 25, 29.97, 30].find((rate) => Math.abs(fps - rate) < 0.02);
  if (known) return known;
  if (Math.abs(fps - 25) < 0.5 || Math.abs(fps - 50) < 1 || Math.abs(fps - 100) < 2) return 25;
  if (Math.abs(fps - 24) < 0.5) return 24;
  return STATUS_FPS;
}

export type StatusPart = { start: number; end: number };

/**
 * Cuts a video into parts of the chosen length, the last one with what is
 * left. A second or two over goes into the parts: a phone's 90 second video is
 * often 90.4, and that has to make three half minutes, not four. Status takes
 * up to 90 seconds, so a part may run a little long.
 */
export function splitParts(duration: number, partSeconds: StatusPartSeconds): StatusPart[] {
  const total = Math.max(1, Math.floor(Math.min(duration, STATUS_MAX_SECONDS) * STATUS_FPS));
  const full = partSeconds * STATUS_FPS;
  const most = full + SPARE_SECONDS * STATUS_FPS;
  const count = Math.ceil(total / most);
  const even = total - (count - 1) * full > most;
  const at = (i: number) => (even ? Math.floor((i * total) / count) : i < count ? i * full : total) / STATUS_FPS;
  return Array.from({ length: count }, (_, i) => ({ start: at(i), end: at(i + 1) }));
}

/**
 * The video bits per second for a part: full quality, or what the size limits
 * allow. whole is the length of all parts together.
 */
export function videoBitrate(preset: StatusPreset, seconds: number, whole: number): number {
  const bytes = Math.min(STATUS_MAX_BYTES / seconds, STATUS_MAX_TOTAL_BYTES / whole);
  const room = (bytes * 8 * 0.94) / 1000 - STATUS_AUDIO_KBPS;
  return Math.round(Math.max(300, Math.min(preset.maxKbps, room))) * 1000;
}

/** About how heavy a part will be, with its sound. */
export function partBytes(preset: StatusPreset, seconds: number, whole: number): number {
  return ((videoBitrate(preset, seconds, whole) + STATUS_AUDIO_KBPS * 1000) * seconds) / 8;
}

/**
 * How many connections the page sends over. A browser opens no more to one
 * address. Measured to our server with a quarter of a second there and back:
 * six together carried four times as much as one.
 */
export const STATUS_CONNECTIONS = 6;
const PIECE_BYTES = { least: 400_000, most: 2_000_000 };

/** A stretch of one part's file. Parts count from 1. */
export type StatusPiece = { part: number; start: number; end: number };

/**
 * Cuts finished parts, given by their sizes, into the pieces they are sent in.
 * The pieces get smaller towards the end, so that no connection is left with a
 * large one while the others have nothing more to do.
 */
export function cutPieces(sizes: number[]): StatusPiece[] {
  let left = sizes.reduce((sum, size) => sum + size, 0);
  const most = Math.max(PIECE_BYTES.most, left / 60);
  const pieces: StatusPiece[] = [];
  sizes.forEach((size, i) => {
    for (let start = 0; start < size; ) {
      const share = Math.ceil(Math.min(most, Math.max(PIECE_BYTES.least, left / (2 * STATUS_CONNECTIONS))));
      // A crumb at the end of a part goes along with the piece before it.
      const end = size - start < share + PIECE_BYTES.least / 2 ? size : start + share;
      pieces.push({ part: i + 1, start, end });
      left -= end - start;
      start = end;
    }
  });
  return pieces;
}

// ---------------------------------------------------------------------------
// The square pixel tag

class Bits {
  private at = 0;
  private readonly bytes: number[];
  constructor(bytes: number[]) {
    this.bytes = bytes;
  }
  get position() {
    return this.at;
  }
  bit(): number {
    if (this.at >= this.bytes.length * 8) throw new RangeError("SPS ended early");
    const b = (this.bytes[this.at >> 3] >> (7 - (this.at & 7))) & 1;
    this.at++;
    return b;
  }
  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 2 + this.bit();
    return v;
  }
  /** Exp Golomb, the variable length number H.264 headers are written in. */
  ue(): number {
    let zeros = 0;
    while (this.bit() === 0) if (++zeros > 31) throw new RangeError("Bad number in SPS");
    return 2 ** zeros - 1 + this.bits(zeros);
  }
}

const HIGH_PROFILES = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135];

function skipScalingList(r: Bits, size: number) {
  let last = 8;
  let next = 8;
  for (let i = 0; i < size; i++) {
    if (next !== 0) {
      const code = r.ue();
      const delta = code % 2 ? (code + 1) / 2 : -code / 2;
      next = (last + delta + 256) % 256;
    }
    last = next === 0 ? last : next;
  }
}

/** An H.264 sequence header (with its NAL byte) saying its pixels are square. */
export function squarePixelSps(nal: Uint8Array): Uint8Array {
  // Take out the bytes H.264 adds so that data never looks like a start code.
  const raw: number[] = [];
  for (let i = 0; i < nal.length; i++) {
    if (i >= 2 && i + 1 <= nal.length && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0) continue;
    raw.push(nal[i]);
  }

  const r = new Bits(raw);
  r.bits(8);
  const profile = r.bits(8);
  r.bits(16);
  r.ue();
  if (HIGH_PROFILES.includes(profile)) {
    const chroma = r.ue();
    if (chroma === 3) r.bit();
    r.ue();
    r.ue();
    r.bit();
    if (r.bit()) {
      for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (r.bit()) skipScalingList(r, i < 6 ? 16 : 64);
    }
  }
  r.ue();
  const order = r.ue();
  if (order === 0) r.ue();
  else if (order === 1) {
    r.bit();
    r.ue();
    r.ue();
    const n = r.ue();
    for (let i = 0; i < n; i++) r.ue();
  }
  r.ue();
  r.bit();
  r.ue();
  r.ue();
  if (!r.bit()) r.bit();
  r.bit();
  if (r.bit()) for (let i = 0; i < 4; i++) r.ue();

  // Everything up to here is kept. What follows is the optional part that may
  // hold the pixel shape.
  const keepTo = r.position;
  const all = raw.flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1));
  const end = all.lastIndexOf(1);
  const SQUARE = [1, 0, 0, 0, 0, 0, 0, 0, 1];
  let tail: number[];
  if (!r.bit()) {
    // Nothing there: add it with the pixel shape and nothing else set.
    tail = [1, ...SQUARE, 0, 0, 0, 0, 0, 0, 0, 0];
  } else {
    if (r.bit() && r.bits(8) === 255) r.bits(32);
    tail = [1, ...SQUARE, ...all.slice(r.position, end)];
  }
  const bits = [...all.slice(0, keepTo), ...tail, 1];
  while (bits.length % 8) bits.push(0);

  const out: number[] = [];
  let zeros = 0;
  for (let i = 0; i < bits.length; i += 8) {
    const b = bits.slice(i, i + 8).reduce((v, x) => v * 2 + x, 0);
    if (zeros >= 2 && b <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(out);
}

type Box = { type: string; start: number; size: number };

function boxes(d: Uint8Array, from: number, to: number): Box[] {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = v.getUint32(at);
    if (size === 1) size = Number(v.getBigUint64(at + 8));
    if (size === 0) size = to - at;
    if (size < 8 || at + size > to) throw new RangeError("Broken MP4 box");
    out.push({ type: String.fromCharCode(...d.subarray(at + 4, at + 8)), start: at, size });
    at += size;
  }
  return out;
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const out = join([new Uint8Array(8), ...body]);
  new DataView(out.buffer).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  return out;
}

function tagAvcC(body: Uint8Array): Uint8Array {
  const v = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const parts: Uint8Array[] = [body.subarray(0, 6)];
  let at = 6;
  for (let i = 0; i < (body[5] & 31); i++) {
    const length = v.getUint16(at);
    const sps = squarePixelSps(body.subarray(at + 2, at + 2 + length));
    parts.push(Uint8Array.of(sps.length >> 8, sps.length & 255), sps);
    at += 2 + length;
  }
  parts.push(body.subarray(at));
  return join(parts);
}

const PASP = box("pasp", Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1));
const PARENTS = ["moov", "trak", "mdia", "minf", "stbl"];

function rebuild(d: Uint8Array, b: Box): Uint8Array {
  const whole = d.subarray(b.start, b.start + b.size);
  if (PARENTS.includes(b.type)) {
    return box(b.type, ...boxes(d, b.start + 8, b.start + b.size).map((c) => rebuild(d, c)));
  }
  if (b.type === "stsd") {
    // Version and entry count, then the entries.
    const entries = boxes(d, b.start + 16, b.start + b.size);
    return box("stsd", d.subarray(b.start + 8, b.start + 16), ...entries.map((e) => rebuild(d, e)));
  }
  if (b.type === "avc1") {
    const kids = boxes(d, b.start + 86, b.start + b.size).filter((k) => k.type !== "pasp");
    const body = kids.map((k) =>
      k.type === "avcC"
        ? box("avcC", tagAvcC(d.subarray(k.start + 8, k.start + k.size)))
        : d.subarray(k.start, k.start + k.size),
    );
    return box("avc1", d.subarray(b.start + 8, b.start + 86), ...body, PASP);
  }
  return whole;
}

function shiftOffsets(d: Uint8Array, from: number, to: number, by: number) {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  for (const b of boxes(d, from, to)) {
    if (PARENTS.includes(b.type)) shiftOffsets(d, b.start + 8, b.start + b.size, by);
    else if (b.type === "stco") {
      for (let i = 0; i < v.getUint32(b.start + 12); i++) {
        const at = b.start + 16 + i * 4;
        v.setUint32(at, v.getUint32(at) + by);
      }
    } else if (b.type === "co64") {
      for (let i = 0; i < v.getUint32(b.start + 12); i++) {
        const at = b.start + 16 + i * 8;
        v.setBigUint64(at, v.getBigUint64(at) + BigInt(by));
      }
    }
  }
}

/**
 * Writes the square pixel tag into a finished MP4, in the file's own header
 * and in the video's. Browsers leave it out. Only the headers change: picture
 * and sound stay byte for byte the same.
 */
export function tagSquarePixels(file: Uint8Array): Uint8Array<ArrayBuffer> {
  const top = boxes(file, 0, file.length);
  const moov = top.find((b) => b.type === "moov");
  const mdat = top.find((b) => b.type === "mdat");
  if (!moov || !mdat) throw new RangeError("Not a finished MP4");
  const next = rebuild(file, moov);
  // The index sits before the picture data, so a longer index moves that data.
  if (moov.start < mdat.start) shiftOffsets(next, 8, next.length, next.length - moov.size);
  return join(top.map((b) => (b === moov ? next : file.subarray(b.start, b.start + b.size))));
}
