// The hand-off between the site and our WhatsApp bot (ops/wabot).
//
// The site makes a sticker's two files and leaves them in a folder named by a
// short random code. The visitor sends that code in our WhatsApp group, and
// the bot, which watches the group, picks the folder up, sends the sticker
// back and deletes it. The two processes share nothing but this folder, so
// either can restart without the other noticing.
//
//   <store>/codes/<code>/sticker.webp   the animated picture
//   <store>/codes/<code>/sound.ogg      its sound (missing for a silent video)
//   <store>/codes/<code>/meta.json      when it expires, whether it has sound
//   <store>/codes/<code>/1.mp4, 2.mp4   instead of a sticker: a Status video
//                                       in its parts, only ever sent in a
//                                       private chat
//   <store>/uploads/<id>-<parts>/       a Status video still arriving
//   <store>/bot-status.json             written by the bot every minute
//
// Kept free of the app's own imports so the tests can load it directly.

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { pipeline } from "node:stream/promises";

/** What a visitor sends in the group. The bot looks for exactly this. */
export const STICKER_CODE_PREFIX = "PASTEANDSAVE=";
const CODE_PATTERN = /^[0-9a-f]{10}$/;

/** How long a code works for. An hour is plenty to join a group and send it. */
export const STICKER_CODE_TTL_MS = 60 * 60 * 1000;

// A ceiling on unclaimed stickers, so a flood of clips cannot fill the disk.
// Each is well under 1 MB; the upload and download limits keep real use far
// below this.
const MAX_WAITING = 3000;

// The bot writes its status every minute. Older than this, it is down.
const STATUS_FRESH_MS = 3 * 60 * 1000;

const INVITE_PATTERN = /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/;

/**
 * Where the shared folder lives. Not inside the system temp folder under the
 * job prefix: the orphan sweep there deletes anything named pasteandsave-*.
 */
export function stickerStoreDir(): string {
  if (process.env.STICKER_STORE_DIR) return process.env.STICKER_STORE_DIR;
  return process.platform === "win32"
    ? path.join(os.tmpdir(), "pns-stickers")
    : "/var/lib/pasteandsave/stickers";
}

/**
 * number is the bot's own, digits only; null from a bot that cannot send clips.
 * campaign: whether it knows the campaign's codes (ops/wabot/campaign.mjs), and
 * films: how many of the campaign's films it sent in the last 24 hours.
 */
export type BotStatus = { invite: string; number: string | null; campaign: boolean; films: number };

let statusCache: { dir: string; at: number; value: BotStatus | null } | null = null;

/**
 * The group invite when the bot is linked, connected and has said so in the
 * last few minutes; null otherwise, and the page then offers the MP4 alone.
 */
export function readBotStatus(dir = stickerStoreDir(), now = Date.now()): BotStatus | null {
  if (statusCache && statusCache.dir === dir && now - statusCache.at < 5000) return statusCache.value;
  let value: BotStatus | null = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "bot-status.json"), "utf8")) as Record<string, unknown>;
    const fresh = typeof raw.updatedAt === "number" && now - raw.updatedAt < STATUS_FRESH_MS;
    if (raw.ready === true && fresh && typeof raw.invite === "string" && INVITE_PATTERN.test(raw.invite)) {
      const number = typeof raw.number === "string" && /^[1-9][0-9]{7,14}$/.test(raw.number) ? raw.number : null;
      value = { invite: raw.invite, number, campaign: raw.campaign === true && number !== null, films: Number(raw.films) || 0 };
    }
  } catch {
    value = null;
  }
  statusCache = { dir, at: now, value };
  return value;
}

/** Forgets the cached status; for the tests. */
export function resetBotStatusCache(): void {
  statusCache = null;
}

export type SavedSticker = { code: string; expiresAt: number };

type StoredFile = { name: string; data: Buffer };

/**
 * Files a finished sticker under a new code. The folder is written under a
 * temporary name and renamed into place, so the bot never sees half of one.
 * Returns null when too many are already waiting.
 */
export async function saveStickerCode(
  files: { webp: Buffer; ogg: Buffer | null },
  dir = stickerStoreDir(),
  now = Date.now(),
): Promise<SavedSticker | null> {
  const stored: StoredFile[] = [{ name: "sticker.webp", data: files.webp }];
  if (files.ogg) stored.push({ name: "sound.ogg", data: files.ogg });
  return saveUnderCode(stored, { sound: Boolean(files.ogg) }, dir, now);
}

async function saveUnderCode(
  files: StoredFile[],
  about: Record<string, unknown>,
  dir: string,
  now: number,
): Promise<SavedSticker | null> {
  const codes = path.join(dir, "codes");
  await fsp.mkdir(codes, { recursive: true });
  await sweepStickerCodes(dir, now);
  if ((await fsp.readdir(codes)).length >= MAX_WAITING) return null;

  // 40 random bits: a guess has about a one in a trillion chance of naming a
  // waiting sticker, and a code is only good for an hour and once.
  const code = randomBytes(5).toString("hex");
  const temp = path.join(codes, `.${code}.partial`);
  await fsp.mkdir(temp);
  try {
    for (const file of files) await fsp.writeFile(path.join(temp, file.name), file.data);
    return await giveCode(temp, code, about, dir, now);
  } catch (err) {
    await fsp.rm(temp, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

async function giveCode(folder: string, code: string, about: Record<string, unknown>, dir: string, now: number) {
  const expiresAt = now + STICKER_CODE_TTL_MS;
  await fsp.writeFile(path.join(folder, "meta.json"), JSON.stringify({ v: 1, createdAt: now, expiresAt, ...about }));
  await fsp.rename(folder, path.join(dir, "codes", code));
  return { code, expiresAt };
}

// ---- Status videos ---------------------------------------------------------
//
// A Status video arrives in many small pieces, several at once, so a phone that
// loses its connection sends one piece again and not all of them. When every
// part is complete they get one code together.

/** Past this little free space no more are taken: they must never fill the disk. */
const KEEP_FREE_BYTES = 15_000_000_000;

export async function roomForClips(dir = stickerStoreDir()): Promise<boolean> {
  const disk = await fsp.statfs(dir);
  return disk.bavail * disk.bsize > KEEP_FREE_BYTES;
}

/**
 * Where a video's parts are collected, as 1.mp4, 2.mp4 and so on. The page makes
 * the id, 32 random hex digits; null for anything else.
 */
export function clipUploadFolder(id: string, parts: number, dir = stickerStoreDir()): string | null {
  return /^[0-9a-f]{32}$/.test(id) ? path.join(dir, "uploads", `${id}-${parts}`) : null;
}

/** Makes that folder. False when it is there already: the same request sent again. */
export async function startClipUpload(folder: string): Promise<boolean> {
  await fsp.mkdir(path.dirname(folder), { recursive: true });
  try {
    await fsp.mkdir(folder);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}

/**
 * Writes a piece where it belongs in its part's file, from the byte at on.
 * Pieces come in any order, several at once, and some of them twice. False when
 * the upload is not there any more.
 */
export async function storeClipPiece(
  folder: string,
  part: number,
  at: number,
  piece: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<boolean> {
  // Made by whichever piece comes first, and never emptied by a later one.
  const flags = fs.constants.O_CREAT | fs.constants.O_WRONLY;
  const file = await fsp.open(path.join(folder, `${part}.mp4`), flags).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (!file) return false;
  let end = at;
  await pipeline(
    piece,
    // Counted as it comes: a request need not say how long it is.
    async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        end += chunk.length;
        if (end > maxBytes) throw new RangeError("the part is too heavy");
        yield chunk;
      }
    },
    file.createWriteStream({ start: at }),
  );
  return true;
}

// Made from the id, so a page that missed our answer can ask again and is given
// the same code. Nobody else knows the id.
const clipCode = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 10);

/**
 * Files a whole Status video under one code. The sizes and lengths go with it:
 * the bot states them in each message, or WhatsApp works them out by decoding
 * the clip and may then compress it again.
 */
export async function saveClipCode(
  id: string,
  about: { caption: string; clips: { width: number; height: number; seconds: number }[] },
  dir = stickerStoreDir(),
  now = Date.now(),
): Promise<SavedSticker> {
  await fsp.mkdir(path.join(dir, "codes"), { recursive: true });
  const folder = clipUploadFolder(id, about.clips.length, dir);
  if (!folder) throw new Error("bad upload id");
  return giveCode(folder, clipCode(id), { kind: "clip", ...about }, dir, now);
}

/** The code an upload was given before, while it still waits. */
export async function findClipCode(id: string, dir = stickerStoreDir()): Promise<SavedSticker | null> {
  const code = clipCode(id);
  try {
    const meta = JSON.parse(await fsp.readFile(path.join(dir, "codes", code, "meta.json"), "utf8"));
    return { code, expiresAt: Number(meta.expiresAt) };
  } catch {
    return null;
  }
}

/** Deletes what nobody asked for in time: stickers, Status videos, and anything half written. */
export async function sweepStickerCodes(dir = stickerStoreDir(), now = Date.now()): Promise<number> {
  let removed = 0;
  const uploads = path.join(dir, "uploads");
  for (const name of await fsp.readdir(uploads).catch(() => [] as string[])) {
    const folder = path.join(uploads, name);
    const changed = (await fsp.stat(folder).catch(() => null))?.mtimeMs ?? now;
    if (now - changed > STICKER_CODE_TTL_MS) {
      await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
      removed++;
    }
  }
  const codes = path.join(dir, "codes");
  for (const name of await fsp.readdir(codes).catch(() => [] as string[])) {
    const folder = path.join(codes, name);
    let expired = false;
    if (CODE_PATTERN.test(name)) {
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(folder, "meta.json"), "utf8")) as { expiresAt?: unknown };
        expired = typeof meta.expiresAt !== "number" || meta.expiresAt < now;
      } catch {
        expired = true;
      }
    } else {
      // A partial folder older than a minute was left by a crash.
      try {
        expired = now - (await fsp.stat(folder)).mtimeMs > 60_000;
      } catch {
        expired = false;
      }
    }
    if (expired) {
      await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
      removed++;
    }
  }
  return removed;
}

// ---- the daily limit -------------------------------------------------------
//
// Every sticker is a message our WhatsApp number sends, and a number that
// sends too much gets banned. So one visitor (one IP address) gets this many
// codes in any 24 hours. Past it they still get their clip as an MP4.
//
// Kept on disk, so a deploy or restart does not hand everyone a fresh five.
// Addresses are stored only as salted hashes: the salt is made once, kept
// beside the counts, and never leaves the server.

export const STICKERS_PER_DAY = 5;
/** Status clips are counted apart, by the bot for each person: a 5 minute video makes up to ten. */
export const CLIPS_PER_DAY = 20;
// The site only sees an address, and a phone network puts many people behind one.
const CLIPS_PER_ADDRESS = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

type Counts = Record<string, number[]>;

// One read and write at a time, so two jobs finishing together cannot both
// read the old count and both get through.
let quotaQueue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = quotaQueue.then(work, work);
  quotaQueue = next.catch(() => {});
  return next;
}

async function salt(dir: string): Promise<string> {
  const file = path.join(dir, ".quota-salt");
  try {
    return (await fsp.readFile(file, "utf8")).trim();
  } catch {
    const made = randomBytes(24).toString("hex");
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file, made, { mode: 0o600 });
    return made;
  }
}

async function readCounts(file: string): Promise<Counts> {
  try {
    const raw = JSON.parse(await fsp.readFile(file, "utf8")) as unknown;
    return raw && typeof raw === "object" ? (raw as Counts) : {};
  } catch {
    return {};
  }
}

async function writeCounts(file: string, counts: Counts): Promise<void> {
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(counts));
  await fsp.rename(temp, file);
}

/** Drops everything older than a day, and anyone left with nothing. */
function prune(counts: Counts, now: number): Counts {
  const kept: Counts = {};
  for (const [key, times] of Object.entries(counts)) {
    if (!Array.isArray(times)) continue;
    const recent = times.filter((t) => typeof t === "number" && now - t < DAY_MS);
    if (recent.length > 0) kept[key] = recent;
  }
  return kept;
}

export type StickerQuota =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; retryAt: number };

/**
 * Takes one of this visitor's daily stickers. release gives it back, for
 * when no code came of it after all (the files failed, the store was full).
 * When none are left, says when the oldest of the day's runs out.
 */
export function takeStickerQuota(owner: string, dir = stickerStoreDir(), now = Date.now()): Promise<StickerQuota> {
  return takeDaily("daily.json", STICKERS_PER_DAY, owner, 1, dir, now);
}

/** The same for a Status video's parts, all of them or none. */
export function takeClipQuota(
  owner: string,
  parts: number,
  dir = stickerStoreDir(),
  now = Date.now(),
): Promise<StickerQuota> {
  return takeDaily("daily-clips.json", CLIPS_PER_ADDRESS, owner, parts, dir, now);
}

function takeDaily(name: string, max: number, owner: string, many: number, dir: string, now: number): Promise<StickerQuota> {
  return serial(async () => {
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, name);
    const key = createHash("sha256").update(`${await salt(dir)}:${owner}`).digest("hex").slice(0, 32);
    const counts = prune(await readCounts(file), now);
    const times = counts[key] ?? [];
    if (times.length + many > max) {
      await writeCounts(file, counts);
      return { ok: false as const, retryAt: Math.min(now, ...times) + DAY_MS };
    }
    counts[key] = [...times, ...Array<number>(many).fill(now)];
    await writeCounts(file, counts);
    return {
      ok: true as const,
      release: () =>
        serial(async () => {
          const later = await readCounts(file);
          const mine = later[key];
          if (!Array.isArray(mine)) return;
          const at = mine.indexOf(now);
          if (at >= 0) mine.splice(at, many);
          await writeCounts(file, prune(later, Date.now()));
        }),
    };
  });
}

/** The message a visitor sends in the group for one code. */
export function stickerCodeMessage(code: string): string {
  return `${STICKER_CODE_PREFIX}${code}`;
}

// WhatsApp reads a sticker's pack name and publisher from an EXIF block in
// the WebP: a little endian TIFF header, one entry with tag 0x5741 of type 7
// (raw bytes), and the JSON right after it at offset 22.
function stickerExif(): Buffer {
  const json = Buffer.from(
    JSON.stringify({
      "sticker-pack-id": "com.pasteandsave.sound",
      "sticker-pack-name": "PasteAndSave",
      "sticker-pack-publisher": "pasteandsave.com",
      emojis: [],
    }),
    "utf8",
  );
  const head = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x16, 0x00, 0x00, 0x00,
  ]);
  head.writeUInt32LE(json.length, 14);
  return Buffer.concat([head, json]);
}

/**
 * The same WebP with our pack name in it, so a sticker saved from the group
 * shows "PasteAndSave" as where it came from. Anything that is not the
 * extended WebP format ffmpeg writes for animations is returned unchanged:
 * the sticker still works, it just has no name.
 */
export function withStickerExif(webp: Buffer): Buffer {
  if (webp.length < 30) return webp;
  if (webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") return webp;
  if (webp.toString("ascii", 12, 16) !== "VP8X") return webp;

  // Every chunk but an EXIF one already there, which this replaces.
  const kept: Buffer[] = [];
  let at = 12;
  while (at + 8 <= webp.length) {
    const id = webp.toString("ascii", at, at + 4);
    const size = webp.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (end > webp.length) return webp;
    if (id !== "EXIF") kept.push(webp.subarray(at, end));
    at = end;
  }
  if (at !== webp.length) return webp;

  const vp8x = Buffer.from(kept[0]);
  vp8x[8] |= 0x08; // the "has EXIF" flag
  kept[0] = vp8x;

  const exif = stickerExif();
  const chunkHead = Buffer.alloc(8);
  chunkHead.write("EXIF", 0, "ascii");
  chunkHead.writeUInt32LE(exif.length, 4);
  const chunk = Buffer.concat([chunkHead, exif, Buffer.alloc(exif.length % 2)]);

  const body = Buffer.concat([...kept, chunk]);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "ascii");
  return Buffer.concat([head, body]);
}
