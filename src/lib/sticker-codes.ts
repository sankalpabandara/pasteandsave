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
//   <store>/bot-status.json             written by the bot every minute
//
// Kept free of the app's own imports so the tests can load it directly.

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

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

export type BotStatus = { invite: string };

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
      value = { invite: raw.invite };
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
  const codes = path.join(dir, "codes");
  await fsp.mkdir(codes, { recursive: true });
  await sweepStickerCodes(dir, now);
  if ((await fsp.readdir(codes)).length >= MAX_WAITING) return null;

  // 40 random bits: a guess has about a one in a trillion chance of naming a
  // waiting sticker, and a code is only good for an hour and once.
  const code = randomBytes(5).toString("hex");
  const expiresAt = now + STICKER_CODE_TTL_MS;
  const temp = path.join(codes, `.${code}.partial`);
  await fsp.mkdir(temp);
  try {
    await fsp.writeFile(path.join(temp, "sticker.webp"), files.webp);
    if (files.ogg) await fsp.writeFile(path.join(temp, "sound.ogg"), files.ogg);
    await fsp.writeFile(
      path.join(temp, "meta.json"),
      JSON.stringify({ v: 1, createdAt: now, expiresAt, sound: Boolean(files.ogg) }),
    );
    await fsp.rename(temp, path.join(codes, code));
  } catch (err) {
    await fsp.rm(temp, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  return { code, expiresAt };
}

/** Deletes stickers whose code ran out unused, and any half written folder. */
export async function sweepStickerCodes(dir = stickerStoreDir(), now = Date.now()): Promise<number> {
  const codes = path.join(dir, "codes");
  let names: string[];
  try {
    names = await fsp.readdir(codes);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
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
