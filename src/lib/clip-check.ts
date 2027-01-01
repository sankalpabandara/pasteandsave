// Looks inside an uploaded Status clip before our WhatsApp number sends it to
// anyone. The page makes these files itself, so only what it can make is let
// through: one ordinary H.264 MP4 in one of its own sizes, no longer than a
// part. Reading the MP4's own index is enough for that; nothing is decoded.
//
// None of the app's own imports, so the tests can load it directly; the rules
// are handed in.

import fsp from "node:fs/promises";

export type ClipInfo = { width: number; height: number; seconds: number };
export type ClipRules = { maxBytes: number; maxSeconds: number; sizes: { width: number; height: number }[] };

/** The index of a clip of a minute is some tens of kilobytes. */
const MAX_INDEX = 4_000_000;

/** What a box's first bytes say. left is how much there is from its start on. */
function boxHead(buf: Buffer, left: number): { type: string; head: number; size: number } {
  let size = buf.readUInt32BE(0);
  let head = 8;
  if (size === 1) {
    size = Number(buf.readBigUInt64BE(8));
    head = 16;
  } else if (size === 0) {
    size = left;
  }
  if (size < head || size > left) throw new RangeError("box runs past the end");
  return { type: buf.toString("latin1", 4, 8), head, size };
}

type Box = { type: string; body: Buffer };

function boxes(buf: Buffer): Box[] {
  const out: Box[] = [];
  let at = 0;
  while (at + 8 <= buf.length) {
    const { type, head, size } = boxHead(buf.subarray(at), buf.length - at);
    out.push({ type, body: buf.subarray(at + head, at + size) });
    if (out.length > 2000) throw new RangeError("too many boxes");
    at += size;
  }
  return out;
}

/** The file's index, or null when it is not one plain MP4. The pictures, nearly all of the file, are not read. */
async function readIndex(file: fsp.FileHandle, length: number): Promise<Buffer | null> {
  const types: string[] = [];
  let index: Buffer | null = null;
  const first = Buffer.alloc(16);
  for (let at = 0; at + 8 <= length; ) {
    await file.read(first, 0, 16, at);
    const { type, head, size } = boxHead(first, length - at);
    if (type === "moov") {
      if (index || size > MAX_INDEX) return null;
      index = Buffer.alloc(size - head);
      await file.read(index, 0, index.length, at + head);
    }
    types.push(type);
    if (types.length > 50) return null;
    at += size;
  }
  return types[0] === "ftyp" && types.includes("mdat") ? index : null;
}

/** The boxes at the end of a path such as mdia, minf, stbl. */
function inside(buf: Buffer, ...path: string[]): Buffer[] {
  let level = [buf];
  for (const type of path) level = level.flatMap((b) => boxes(b).filter((x) => x.type === type).map((x) => x.body));
  return level;
}

/** The clip's size and length, or null when it is not a clip this site makes. */
export async function checkClip(path: string, rules: ClipRules): Promise<ClipInfo | null> {
  let file: fsp.FileHandle | null = null;
  try {
    file = await fsp.open(path);
    const length = (await file.stat()).size;
    if (length > rules.maxBytes) return null;
    const moov = await readIndex(file, length);
    if (!moov) return null;

    const [mvhd] = inside(moov, "mvhd");
    const long = mvhd[0] === 1;
    const scale = mvhd.readUInt32BE(long ? 20 : 12);
    const seconds = (long ? Number(mvhd.readBigUInt64BE(24)) : mvhd.readUInt32BE(16)) / scale;
    if (!(seconds > 0 && seconds <= rules.maxSeconds)) return null;

    const pictures: { width: number; height: number }[] = [];
    for (const stsd of inside(moov, "trak", "mdia", "minf", "stbl", "stsd")) {
      for (const entry of boxes(stsd.subarray(8))) {
        if (entry.type === "avc1") pictures.push({ width: entry.body.readUInt16BE(24), height: entry.body.readUInt16BE(26) });
        else if (entry.type !== "mp4a") return null;
      }
    }
    if (pictures.length !== 1) return null;
    const { width, height } = pictures[0];
    if (!rules.sizes.some((p) => p.width === width && p.height === height)) return null;
    return { width, height, seconds };
  } catch {
    return null;
  } finally {
    await file?.close();
  }
}
