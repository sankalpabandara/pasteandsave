// Looks inside an uploaded Status clip before our WhatsApp number sends it to
// anyone. The page makes these files itself, so only what it can make is let
// through: one ordinary H.264 MP4 in one of its two sizes, no longer than a
// part. Reading the MP4's own index is enough for that; nothing is decoded.
//
// No imports, so the tests can load it directly; the rules are handed in.

export type ClipInfo = { width: number; height: number; seconds: number };
export type ClipRules = { maxBytes: number; maxSeconds: number; sizes: { width: number; height: number }[] };

type Box = { type: string; body: Buffer };

function boxes(buf: Buffer): Box[] {
  const out: Box[] = [];
  let at = 0;
  while (at + 8 <= buf.length) {
    let size = buf.readUInt32BE(at);
    let head = 8;
    if (size === 1) {
      if (at + 16 > buf.length) throw new RangeError("box header cut off");
      size = Number(buf.readBigUInt64BE(at + 8));
      head = 16;
    } else if (size === 0) {
      size = buf.length - at;
    }
    if (size < head || at + size > buf.length) throw new RangeError("box runs past the end");
    out.push({ type: buf.toString("latin1", at + 4, at + 8), body: buf.subarray(at + head, at + size) });
    if (out.length > 2000) throw new RangeError("too many boxes");
    at += size;
  }
  return out;
}

/** The boxes at the end of a path such as mdia, minf, stbl. */
function inside(buf: Buffer, ...path: string[]): Buffer[] {
  let level = [buf];
  for (const type of path) level = level.flatMap((b) => boxes(b).filter((x) => x.type === type).map((x) => x.body));
  return level;
}

/** The clip's size and length, or null when it is not a clip this site makes. */
export function checkClip(file: Buffer, rules: ClipRules): ClipInfo | null {
  try {
    if (file.length > rules.maxBytes) return null;
    const top = boxes(file);
    if (top[0]?.type !== "ftyp" || !top.some((b) => b.type === "mdat")) return null;
    const moov = top.filter((b) => b.type === "moov");
    if (moov.length !== 1) return null;

    const [mvhd] = inside(moov[0].body, "mvhd");
    const long = mvhd[0] === 1;
    const scale = mvhd.readUInt32BE(long ? 20 : 12);
    const length = long ? Number(mvhd.readBigUInt64BE(24)) : mvhd.readUInt32BE(16);
    const seconds = length / scale;
    if (!(seconds > 0 && seconds <= rules.maxSeconds)) return null;

    const pictures: { width: number; height: number }[] = [];
    for (const stsd of inside(moov[0].body, "trak", "mdia", "minf", "stbl", "stsd")) {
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
  }
}
