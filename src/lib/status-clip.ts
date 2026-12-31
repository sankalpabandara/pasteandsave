// The rules for a WhatsApp Status clip: its size, how a long video is cut into
// parts, how many bits each part may spend, and the square pixel tag. Kept free
// of imports so the tests can load it directly.
//
// The 1152x1920 size and the tag come from StatusDrop's measurements of
// December 2026 (github.com/Shamanthnp1/WAstatus): a forwarded clip of that
// size, tagged with square pixels, was the one WhatsApp did not compress again.

export type StatusQuality = "1080" | "720";
export type StatusPreset = { width: number; height: number; maxKbps: number };

export const STATUS_PRESETS: Record<StatusQuality, StatusPreset> = {
  "1080": { width: 1152, height: 1920, maxKbps: 3800 },
  "720": { width: 720, height: 1280, maxKbps: 2200 },
};
export const STATUS_PART_SECONDS = [30, 60] as const;
export type StatusPartSeconds = (typeof STATUS_PART_SECONDS)[number];
export const STATUS_FPS = 30;
export const STATUS_AUDIO_KBPS = 128;
/** WhatsApp treats 16 MB as the most a normal video may weigh. */
export const STATUS_MAX_BYTES = 16 * 1000 * 1000;
/** Ten half minute parts. More would fill the memory of a small phone. */
export const STATUS_MAX_SECONDS = 300;

/** What an uploaded clip must keep to (see clip-check.ts). A second over covers rounding. */
export const STATUS_CLIP_RULES = {
  maxBytes: STATUS_MAX_BYTES,
  maxSeconds: Math.max(...STATUS_PART_SECONDS) + 1,
  sizes: Object.values(STATUS_PRESETS),
};

export type StatusPart = { start: number; end: number };

/**
 * Cuts a video into parts, each a touch under the chosen length so rounding
 * never pushes one over it. When the last part would be shorter than two
 * seconds, all parts are made equal instead.
 */
export function splitParts(duration: number, partSeconds: StatusPartSeconds): StatusPart[] {
  const total = Math.max(1, Math.floor(Math.min(duration, STATUS_MAX_SECONDS) * STATUS_FPS));
  const full = partSeconds * STATUS_FPS - 6;
  const count = Math.ceil(total / full);
  const last = total - (count - 1) * full;
  const even = count > 1 && last < 2 * STATUS_FPS;
  const at = (i: number) => (even ? Math.floor((i * total) / count) : Math.min(i * full, total)) / STATUS_FPS;
  return Array.from({ length: count }, (_, i) => ({ start: at(i), end: at(i + 1) }));
}

/** The most video bits per second that still keep a part under the size limit. */
export function videoBitrate(preset: StatusPreset, seconds: number): number {
  const room = (STATUS_MAX_BYTES * 8 * 0.94) / seconds / 1000 - STATUS_AUDIO_KBPS;
  return Math.round(Math.max(300, Math.min(preset.maxKbps, room))) * 1000;
}

/**
 * The part of the picture to keep. The picture is fitted into a 9:16 box as
 * wide as the clip, and what sticks out above and below the clip is cut. An
 * ordinary upright video loses about 3 percent at the top and the bottom on
 * 1152x1920, a wide one loses nothing.
 */
export function cropFor(preset: StatusPreset, width: number, height: number) {
  const boxHeight = Math.max(preset.height, (preset.width * 16) / 9);
  const scale = Math.min(preset.width / width, boxHeight / height);
  const keep = Math.min(height, Math.round(preset.height / scale));
  return { left: 0, top: Math.floor((height - keep) / 2), width, height: keep };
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
