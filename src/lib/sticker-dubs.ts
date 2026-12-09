// Where a voice recording waits between being sent and being put on a clip.
//
// The visitor records their voice (or chooses an audio file) and it is sent
// first, on its own, so it is checked and made into plain WAV at once and a
// bad one is reported before any video is uploaded. The sticker job then asks
// for it by the id this file made. An id works once, only for the address that
// sent it, and only for a few minutes.
//
// Held in memory and in the system temp folder, like the jobs themselves: a
// restart loses the ones waiting, and the page then asks for the recording
// again. Kept free of the app's own imports so the tests can load it directly.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

/** Named like the job folders, so a folder a crash left behind is swept with them. */
export const DUB_DIR_PREFIX = "pasteandsave-dub-";

/** Long enough to choose the video part and press Make sticker. */
export const DUB_TTL_MS = 10 * 60 * 1000;

// Everyone together, and each visitor, so recordings cannot fill the disk.
const MAX_WAITING = 300;
const MAX_PER_OWNER = 4;

type Entry = { dir: string; file: string; owner: string; expiresAt: number };

// One map for the whole process, even when the route files that use it are
// built as separate bundles.
const holder = globalThis as unknown as { __stickerDubs?: Map<string, Entry> };
const waiting: Map<string, Entry> = (holder.__stickerDubs ??= new Map());

function remove(id: string, entry: Entry) {
  waiting.delete(id);
  fs.rm(entry.dir, { recursive: true, force: true }, () => {});
}

function sweep(now: number) {
  for (const [id, entry] of waiting) {
    if (entry.expiresAt <= now) remove(id, entry);
  }
}

/**
 * Keeps a finished dub (a WAV file inside dir) for its owner and returns its
 * id, or null when there is no room. dir is deleted with the dub.
 */
export function registerDub(owner: string, dir: string, file: string, now = Date.now()): string | null {
  sweep(now);
  let mine = 0;
  for (const entry of waiting.values()) if (entry.owner === owner) mine++;
  if (waiting.size >= MAX_WAITING || mine >= MAX_PER_OWNER) return null;
  const id = randomBytes(16).toString("hex");
  waiting.set(id, { dir, file, owner, expiresAt: now + DUB_TTL_MS });
  return id;
}

/** Whether this address has a dub waiting under this id, without taking it. */
export function peekDub(id: string, owner: string, now = Date.now()): boolean {
  const entry = waiting.get(id);
  return Boolean(entry && entry.owner === owner && entry.expiresAt > now);
}

/**
 * The path of a waiting dub, handed over once. The caller moves the file away
 * and the folder it sat in is deleted. null when the id is unknown, has run
 * out, or belongs to another address.
 */
export function takeDub(id: string, owner: string, now = Date.now()): { file: string; dir: string } | null {
  const entry = waiting.get(id);
  if (!entry || entry.owner !== owner || entry.expiresAt <= now) {
    if (entry && entry.expiresAt <= now) remove(id, entry);
    return null;
  }
  waiting.delete(id);
  try {
    if (!fs.statSync(entry.file).isFile()) return null;
  } catch {
    return null;
  }
  return { file: entry.file, dir: entry.dir };
}

/** The folder a dub is made in, under the system temp folder. */
export function dubWorkDir(tmpRoot: string): string {
  return fs.mkdtempSync(path.join(tmpRoot, DUB_DIR_PREFIX));
}

/** How many are waiting; for the tests. */
export function waitingDubs(): number {
  return waiting.size;
}
