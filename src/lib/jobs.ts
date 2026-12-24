import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import {
  EXTRACTOR_ARGS,
  FFMPEG_DIR,
  YTDLP_PATH,
  networkArgs,
  siteArgs,
  proxyArgs,
  classifyFailure,
  proxyAvailable,
  forceProxyArgs,
  extractorFingerprint,
  worthProxyRetry,
  plainProxyArgs,
  looksLikeProxyAuthFailure,
  isAddressRefused,
  exitBroke,
  exitUnreachable,
  failureFingerprint,
  failureReason,
  isYouTube,
} from "./ytdlp";
import { noteProxyRefused, proxyGeneration, rotateProxyNow } from "./proxy-health";
import { BusyError, VisitorBusyError, jobLimiter, jobsPerVisitor } from "./concurrency";
import { pickProbeUrl, cdnAcceptsDirect } from "./cdn-probe";
import { logEvent } from "./analytics";
import { ByteMeter, routeOf, type Route } from "./traffic";
import { infoExit, infoFor, peekExtractorKey, takeInfo } from "./info-cache";
import {
  DownloadPace,
  JOB_HARD_CAP_MS,
  cannotFinish,
  extraTimeMs,
  isCrawling,
  parseProgress,
} from "./download-pace";
import { anotherExit, markExitBad, markExitBadFor, markExitGood, pickExit, poolActive } from "./proxy-pool";
import { hostNeedsProxy, shouldTryDirect } from "./proxy-routing";
import {
  AGE_CHECK_COUNTRY_MESSAGE,
  isRegionExit,
  nextRegionExit,
  regionExit,
  regionExitAllowed,
  regionExitEnabled,
  regionKindOf,
  youtubeMayAnswerElsewhere,
} from "./region-exit";
import { countryOf } from "./geoip";
import { lookUpThreadsInfo, threadsPost } from "./threads";
import {
  WEBP_LADDER,
  WEBP_MAX_BYTES,
  clipArgs,
  dubArgs,
  dubNormalizeArgs,
  opusArgs,
  stickerFilename,
  webpArgs,
  type StickerClip,
} from "./sticker-clip";
import { readBotStatus, saveStickerCode, takeStickerQuota, withStickerExif } from "./sticker-codes";

/**
 * Sites whose downloads replay the lookup's own links instead of reading the
 * page a second time: Facebook and Instagram, both on Meta's CDN.
 *
 * Facebook gives different answers to different addresses: most reels come
 * back with around 11 formats, but reel 1147657863865665 had no video at all
 * for this server and only 2 formats through WARP. A download that read the page
 * again could get no video where the lookup got one, or a format list without
 * the quality the visitor picked, which is what the logged FORMAT_UNAVAILABLE
 * failures were. Its CDN links are not tied to the address that fetched them
 * (an HD file read through WARP downloaded direct in 3 seconds), so replaying
 * them is safe.
 *
 * Instagram does the same with sound. A post's lookup can list its audio
 * stream while a second reading, a moment later, gets only the picture, so an
 * MP3 the lookup offered failed at the conversion step: 4 Instagram audio
 * downloads in the week to 2026-12-21, each then sent through the proxy for
 * the same result. Its links are not tied to the reading address either
 * (2026-12-21: a post read through a pool exit downloaded direct).
 *
 * Threads has no extractor in yt-dlp at all: its lookup is written by
 * threads.ts from the post's embed page, so the download can only replay it.
 *
 * Kept to these: other sites, TikTok for one, need what the extraction set
 * up along with the links.
 */
function reusesLookup(rawUrl: string): boolean {
  try {
    return /(?:^|\.)(?:facebook\.com|fb\.watch|fb\.com|instagram\.com|instagr\.am|threads\.com|threads\.net)$/i.test(
      new URL(rawUrl).hostname,
    );
  } catch {
    return false;
  }
}

export type JobStatus =
  | "starting"
  | "downloading"
  | "converting"
  | "done"
  | "error";

export type Job = {
  id: string;
  status: JobStatus;
  percent: number;
  error?: string;
  tmpDir: string;
  filePath?: string;
  filename?: string;
  /** The sound sticker maker's code for our WhatsApp group, when the bot is up. */
  sticker?: { code: string; invite: string; expiresAt: number };
  /** Set instead of sticker when the visitor used today's stickers: when they can make more. */
  stickerLimitedUntil?: number;
  createdAt: number;
  /** When a download finished or failed, so its file is kept a while after a long run. */
  endedAt?: number;
};

const jobs = new Map<string, Job>();

const JOB_TTL_MS = 15 * 60 * 1000;
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
// A ceiling on the metadata read alone. The whole-job timeout is ten minutes,
// which is far too long to sit on a proxy connection that has gone quiet: it
// spends the visitor's patience before falling back to something that works.
const EXTRACT_TIMEOUT_MS = 75 * 1000;

// The extracted metadata. Three places have to know this is not a downloaded
// file: the retry cleanup, the output picker, and the sweep.
const INFO_NAME = "info.json";

// Job folders are named with this prefix so orphans can be recognised later.
const TMP_PREFIX = "pasteandsave-";

// yt-dlp here is a self-unpacking build: the process started is a small
// loader, the real work runs in a child of it, and that runs ffmpeg in turn.
// Killing the loader alone left the rest running with no parent: on
// 15 October a download stopped at its ten-minute deadline was still fetching
// four minutes later. So each yt-dlp starts as the head of its own process
// group, and the whole group is stopped together.
const OWN_GROUP = process.platform !== "win32";

function stopTree(child: ChildProcess | null, signal: NodeJS.Signals = "SIGKILL"): void {
  if (!child || child.exitCode !== null) return;
  try {
    if (OWN_GROUP && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

// A download through a pool exit that is crawling moves to another exit
// rather than eating the job's deadline. On 15 October one exit passed every
// YouTube test and still delivered 0.1 MB/s, and a 1080p download on it ran
// out of time. After 20 seconds, more than six minutes to go at under 2 MB/s
// means the exit is the problem (see isCrawling in download-pace.ts, and why
// not the ETA yt-dlp prints). Twice per job at most: past that the exits are
// not the problem, and each switch starts the file again from nothing.
const MAX_CRAWL_SWITCHES = 2;

// How many downloads may run past the first deadline at once. A long one
// holds one of the three download slots for up to half an hour, so only one
// at a time, leaving two for everyone else.
const MAX_EXTENDED_JOBS = 1;
let extendedJobs = 0;

// A running job's folder holds the file being written. It is never swept
// before the hard cap, and a finished one is kept a few minutes after it ends
// so the visitor can still collect a file that took twenty minutes to make.
const RUNNING_JOB_KEEP_MS = JOB_HARD_CAP_MS + 5 * 60 * 1000;
const FINISHED_JOB_KEEP_MS = 5 * 60 * 1000;

// Removes job folders left behind by a previous run of the process.
//
// A finished job deletes its own folder, and a stalled one is swept by TTL,
// but both rely on the job map, which lives in memory. A restart, a crash or a
// deploy loses that map while the folders stay on disk, holding a part-written
// video each. Nothing ever came back for them, so on a server that restarts
// regularly they only accumulate, and at forty-odd megabytes a download that
// fills a disk quietly.
//
// Only folders older than the job TTL are touched. Anything younger could
// belong to a download running right now.
//
// Directories only, and that is not a detail. The deploy script keeps its
// flock at /tmp/pasteandsave-deploy.lock, which shares this prefix and is a
// file. Deleting it would not stop the deploy holding the lock, but the next
// one would create a new file, take the lock on a different inode, and run at
// the same time as the first, which is the exact thing that lock prevents.
// mkdtemp only ever makes directories, so requiring one separates our folders
// from anything else that happens to be named alike.
// yt-dlp's own leftovers are swept too. The Linux build is a self-unpacking
// archive: every run unpacks about 82 MB into /tmp/_MEIxxxxxx and removes it
// on a normal exit, but a process killed outright cannot, and every timeout,
// restart and health check that killed one left its folder behind. By
// 12 October there were 598 of them holding 27 GB. Two hours is far longer
// than any yt-dlp run here lasts, so anything older is abandoned.
const MEI_PREFIX = "_MEI";
const MEI_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export function sweepOrphanedTmpDirs(root = os.tmpdir(), now = Date.now()): number {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  // A download past its first deadline writes into one file for a long time,
  // so its folder's own date can look old while it is still in use.
  const live = new Set([...jobs.values()].map((j) => j.tmpDir));
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (live.has(path.join(root, entry.name))) continue;
    const ours = entry.name.startsWith(TMP_PREFIX);
    const ytdlp = entry.name.startsWith(MEI_PREFIX);
    if (!ours && !ytdlp) continue;
    const cutoff = now - (ours ? JOB_TTL_MS : MEI_MAX_AGE_MS);
    const dir = path.join(root, entry.name);
    try {
      if (fs.statSync(dir).mtimeMs > cutoff) continue;
      fs.rmSync(dir, { recursive: true, force: true });
      removed++;
    } catch {
      // Someone else's folder, or already gone. Neither is our problem.
    }
  }
  if (removed > 0) {
    console.log(`[jobs] cleared ${removed} abandoned temp folder(s)`);
  }
  return removed;
}

// Once when the server starts, then every hour, because yt-dlp leaves a
// folder behind whenever one is killed, not only across restarts.
sweepOrphanedTmpDirs();
setInterval(() => sweepOrphanedTmpDirs(), 60 * 60 * 1000).unref?.();

function sweepStaleJobs() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    const age = now - job.createdAt;
    const ended = job.status === "done" || job.status === "error";
    if (!ended) {
      if (age > RUNNING_JOB_KEEP_MS) cleanupJob(id);
      continue;
    }
    if (age > JOB_TTL_MS && now - (job.endedAt ?? job.createdAt) > FINISHED_JOB_KEEP_MS) {
      cleanupJob(id);
    }
  }
}

function cleanupJob(id: string) {
  const job = jobs.get(id);
  if (!job) return;
  jobs.delete(id);
  fsp.rm(job.tmpDir, { recursive: true, force: true }).catch(() => {});
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

export function claimJobFile(id: string): Job | undefined {
  const job = jobs.get(id);
  if (!job || job.status !== "done") return undefined;
  return job;
}

export function finalizeJob(id: string) {
  cleanupJob(id);
}

/** A dub taken from sticker-dubs: its WAV file, and the folder to delete once it is moved. */
export type ClaimedDub = { file: string; dir: string };

// owner is who asked, the visitor's address, so one person cannot hold every
// download slot. Optional so callers with no visitor behind them still work.
type StartJobOptions = { owner?: string } & (
  | {
      mode: "video";
      url: string;
      formatId: string;
      title: string;
      hasAudio?: boolean;
      /** Set by the sound sticker maker: the saved video is cut down to this clip. */
      clip?: StickerClip;
      /** With a clip: the visitor's voice (see sticker-dubs) to put on it, already claimed. */
      dub?: ClaimedDub;
    }
  | {
      mode: "audio";
      url: string;
      title: string;
      audioFormat?: "mp3" | "m4a";
      bitrate?: number | null;
    }
);

/**
 * Takes this visitor's share and a site-wide slot, makes the job's folder and
 * registers the job. Shared by every kind of download so they all count
 * against the same limits.
 */
function openJob(owner?: string): { id: string; job: Job; tmpDir: string; releaseOnce: () => void } {
  sweepStaleJobs();

  // This visitor's share first, so someone already at their limit is told
  // that, rather than taking a site-wide slot only to give it back.
  const releaseOwner = owner ? jobsPerVisitor.tryTake(owner) : () => {};
  if (!releaseOwner) {
    throw new VisitorBusyError();
  }
  // A download holds its slot for its whole duration, so reject rather than
  // queue when the server is already at capacity.
  const release = jobLimiter.tryAcquire();
  if (!release) {
    releaseOwner();
    throw new BusyError();
  }
  let released = false;
  const releaseOnce = () => {
    if (released) return;
    released = true;
    release();
    releaseOwner();
  };

  const id = randomUUID();
  // A full disk or a missing tmp folder throws here, after both slots were
  // taken and before anything exists that would give them back. Without this
  // each such failure lost a site-wide download slot until the next restart.
  let tmpDir: string;
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), TMP_PREFIX));
  } catch (err) {
    releaseOnce();
    throw err;
  }
  const job: Job = {
    id,
    status: "starting",
    percent: 0,
    tmpDir,
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  return { id, job, tmpDir, releaseOnce };
}

// A photo is a few megabytes; anything far past that is not what was asked for.
const MAX_FILE_BYTES = 40 * 1024 * 1024;

/**
 * Saves one file straight from its address, for media yt-dlp does not list,
 * such as the photos in an X post. The caller passes only addresses it has
 * already checked (x-photos.ts keeps pbs.twimg.com media links and nothing
 * else), and redirects are refused, so this never fetches anywhere else.
 */
export function startFileJob(opts: { owner?: string; url: string; title: string; ext: string; site: string }): string {
  const { id, job, tmpDir, releaseOnce } = openJob(opts.owner);
  let bytes = 0;
  const ext = /^[a-z0-9]{2,5}$/i.test(opts.ext) ? opts.ext.toLowerCase() : "bin";
  void (async () => {
    try {
      job.status = "downloading";
      const res = await fetch(opts.url, {
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" },
      });
      const declared = Number(res.headers.get("content-length") || 0);
      if (!res.ok || declared > MAX_FILE_BYTES) {
        await res.arrayBuffer().catch(() => undefined);
        throw new Error(`file fetch answered ${res.status}`);
      }
      const body = Buffer.from(await res.arrayBuffer());
      bytes = body.length;
      if (body.length === 0 || body.length > MAX_FILE_BYTES) throw new Error("file was empty or too large");
      const filePath = path.join(tmpDir, `file.${ext}`);
      await fsp.writeFile(filePath, body);
      job.filePath = filePath;
      job.filename = `${sanitizeFilename(opts.title)}.${ext}`;
      job.percent = 100;
      job.status = "done";
    } catch (err) {
      console.error(`[job ${id}] file download failed url_host=${safeHost(opts.url)}: ${err instanceof Error ? err.message : "error"}`);
      job.status = "error";
      job.error = "That file couldn't be saved. Please try again.";
      fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    } finally {
      logResult(job, { site: opts.site, mode: "video", route: "direct", moved: { direct: bytes }, tries: 1, code: "NETWORK_FAILED" });
      releaseOnce();
    }
  })();
  return id;
}

/**
 * Writes down how a download ended, once, for the admin panel: whether it
 * worked, how long it took, and the bytes each route really carried.
 */
function logResult(
  job: Job,
  r: {
    site?: string;
    host?: string;
    mode: "video" | "audio";
    route?: Route;
    moved?: Partial<Record<Route, number>>;
    tries: number;
    code: string;
  },
): void {
  const ok = job.status === "done";
  const moved: Record<string, number> = {};
  for (const [route, bytes] of Object.entries(r.moved ?? {})) if (bytes) moved[route] = bytes;
  void logEvent({
    type: "result",
    ok,
    ...(r.site ? { site: r.site } : {}),
    ...(r.host ? { host: r.host } : {}),
    mode: r.mode,
    ...(r.route ? { route: r.route } : {}),
    ...(Object.keys(moved).length > 0 ? { moved } : {}),
    ms: Date.now() - job.createdAt,
    tries: r.tries,
    ...(ok ? {} : { code: r.code }),
  });
}

// The sticker maker's clip of a video, and how long making one may take. A
// clip is ten seconds at most, so a minute and a half is already generous.
const CLIP_NAME = "sticker.mp4";
const CLIP_TIMEOUT_MS = 90 * 1000;
const CLIP_FAILED = "That video could not be cut into a clip. Try another start time or another video.";
const FFMPEG_PATH = path.join(FFMPEG_DIR, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

// A clip and its sticker files together: the clip, up to four tries at the
// WebP and two sound passes, each with its own CLIP_TIMEOUT_MS. Real runs take
// seconds; this is only the point where a stuck one is given up on.
const STICKER_JOB_TIMEOUT_MS = 4 * 60 * 1000;

/**
 * Runs ffmpeg once for the sticker maker. Resolves true when output was
 * written and has something in it. track is handed the running process, and
 * null once it ends, so a job deadline can stop it. quiet leaves a failure
 * out of the log, for a step that is expected to fail sometimes.
 */
function runFfmpeg(
  args: string[],
  output: string,
  track: (child: ChildProcess | null) => void,
  label: string,
  what: string,
  quiet = false,
): Promise<boolean> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(FFMPEG_PATH, args, {
        windowsHide: true,
        detached: OWN_GROUP,
        stdio: ["ignore", "ignore", "pipe"],
      });
    } catch (err) {
      console.error(`[${label}] ${what} spawn failed: ${err instanceof Error ? err.message : "error"}`);
      resolve(false);
      return;
    }
    track(child);
    let tail = "";
    child.stderr?.on("data", (d: Buffer) => {
      tail = (tail + d.toString()).slice(-1500);
    });
    const timer = setTimeout(() => stopTree(child), CLIP_TIMEOUT_MS);
    let settled = false;
    const done = async (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      track(null);
      if (code !== 0) {
        // The paths in here are the job's own temporary ones, and this stays
        // in the server log; the visitor only ever sees CLIP_FAILED.
        if (!quiet) console.error(`[${label}] ${what} failed exit=${code} ${tail.replace(/\s+/g, " ").slice(-300)}`);
        resolve(false);
        return;
      }
      try {
        resolve((await fsp.stat(output)).size > 0);
      } catch {
        resolve(false);
      }
    };
    child.on("error", () => void done(-1));
    child.on("close", (code) => void done(code));
  });
}

/** Cuts one sticker clip. */
function makeClip(
  input: string,
  output: string,
  clip: StickerClip,
  track: (child: ChildProcess | null) => void,
  label: string,
): Promise<boolean> {
  return runFfmpeg(clipArgs(input, output, clip), output, track, label, "clip");
}

/**
 * Turns what a visitor sent as their voice (any recording or audio file) into
 * the plain WAV the dub step reads. false when it is not sound ffmpeg can read.
 */
export function makeDubWav(input: string, output: string): Promise<boolean> {
  return runFfmpeg(dubNormalizeArgs(input, output), output, () => {}, "dub", "normalize", true);
}

const DUB_FAILED = "Your voice could not be put on the clip. Record it again and try once more.";

/** Moves a claimed dub into the job's own folder, so it is cleaned up with the job. */
function adoptDub(dub: ClaimedDub, tmpDir: string): string | null {
  const target = path.join(tmpDir, "dub.wav");
  try {
    fs.renameSync(dub.file, target);
    return target;
  } catch {
    return null;
  } finally {
    fs.rm(dub.dir, { recursive: true, force: true }, () => {});
  }
}

/**
 * Puts the visitor's voice on a finished clip, in place. With keepOriginal the
 * clip's own sound stays quietly underneath; a clip that has none cannot be
 * mixed, so that is tried again as the voice alone.
 */
async function applyDub(
  clipPath: string,
  dubPath: string,
  seconds: number,
  keepOriginal: boolean,
  track: (child: ChildProcess | null) => void,
  label: string,
): Promise<boolean> {
  const dubbed = path.join(path.dirname(clipPath), "dubbed.mp4");
  let ok = await runFfmpeg(dubArgs(clipPath, dubPath, dubbed, seconds, keepOriginal), dubbed, track, label, "dub", keepOriginal);
  if (!ok && keepOriginal) {
    ok = await runFfmpeg(dubArgs(clipPath, dubPath, dubbed, seconds, false), dubbed, track, label, "dub");
  }
  if (!ok) return false;
  try {
    await fsp.rename(dubbed, clipPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Makes the two files our WhatsApp bot sends, from a finished clip, and files
 * them under a code. Only while the bot is linked and running: otherwise
 * there is nobody to send the code to, and the visitor gets the MP4 alone.
 *
 * Never fails the job. Any problem here is logged and the visitor still gets
 * the clip, just without a code.
 */
async function makeWhatsAppSticker(
  clipPath: string,
  workDir: string,
  seconds: number,
  owner: string | undefined,
  track: (child: ChildProcess | null) => void,
  label: string,
): Promise<Pick<Job, "sticker" | "stickerLimitedUntil">> {
  const status = readBotStatus();
  if (!status) return {};
  // Before any work: a visitor over the daily limit gets the MP4 alone.
  let quota;
  try {
    quota = await takeStickerQuota(owner ?? "unknown");
  } catch (err) {
    console.error(`[${label}] sticker quota unreadable: ${err instanceof Error ? err.message : "error"}`);
    return {};
  }
  if (!quota.ok) return { stickerLimitedUntil: quota.retryAt };
  const sticker = await makeStickerFiles(clipPath, workDir, seconds, status.invite, track, label);
  if (!sticker) await quota.release().catch(() => {});
  return sticker ? { sticker } : {};
}

/** The WebP and Opus files, filed under a new code. undefined when anything fails. */
async function makeStickerFiles(
  clipPath: string,
  workDir: string,
  seconds: number,
  invite: string,
  track: (child: ChildProcess | null) => void,
  label: string,
): Promise<Job["sticker"]> {
  try {
    // The picture and the sound are made at the same time, which saves the
    // sound's second or so from every sticker.
    const picture = (async () => {
      const webpPath = path.join(workDir, "sticker.webp");
      for (const step of WEBP_LADDER) {
        if (!(await runFfmpeg(webpArgs(clipPath, webpPath, step), webpPath, track, label, "webp"))) return null;
        if ((await fsp.stat(webpPath)).size <= WEBP_MAX_BYTES) return fsp.readFile(webpPath);
      }
      console.error(`[${label}] webp still over ${WEBP_MAX_BYTES} bytes at the lowest quality`);
      return null;
    })();

    // A video with no sound fails the first pass, which is expected, so that
    // one is not logged; the sticker is then sent without sound. Only the
    // picture's ffmpeg is handed to the job's stop button: the sound takes
    // under a second, and runFfmpeg's own time limit still covers it.
    const sound = (async () => {
      const middle = path.join(workDir, "sound-stereo.ogg");
      const oggPath = path.join(workDir, "sound.ogg");
      const [first, second] = opusArgs(clipPath, middle, oggPath, seconds);
      const untracked = () => {};
      if (!(await runFfmpeg(first, middle, untracked, label, "sound", true))) return null;
      if (!(await runFfmpeg(second, oggPath, untracked, label, "sound"))) return null;
      return fsp.readFile(oggPath);
    })();

    const [webp, ogg] = await Promise.all([picture, sound]);
    if (!webp) return undefined;

    const saved = await saveStickerCode({ webp: withStickerExif(webp), ogg });
    if (!saved) {
      console.error(`[${label}] sticker store is full, sending the clip without a code`);
      return undefined;
    }
    return { code: saved.code, invite, expiresAt: saved.expiresAt };
  } catch (err) {
    console.error(`[${label}] sticker files failed: ${err instanceof Error ? err.message : "error"}`);
    return undefined;
  }
}

/**
 * A sticker clip from a video the visitor sent from their own device. The
 * upload route has already written it to disk; it is moved into the job's
 * folder at once, so it is cleaned up with the job whatever happens next.
 */
export async function startUploadClipJob(opts: {
  owner?: string;
  inputPath: string;
  title: string;
  clip: StickerClip;
  dub?: ClaimedDub;
}): Promise<string> {
  const { id, job, tmpDir, releaseOnce } = openJob(opts.owner);
  const input = path.join(tmpDir, "upload");
  try {
    await fsp.rename(opts.inputPath, input);
  } catch (err) {
    releaseOnce();
    cleanupJob(id);
    throw err;
  }
  const dubPath = opts.dub ? adoptDub(opts.dub, tmpDir) : null;
  if (opts.dub && !dubPath) {
    releaseOnce();
    cleanupJob(id);
    throw new Error("the dub could not be moved");
  }
  job.status = "converting";
  let current: ChildProcess | null = null;
  let failCode = "CLIP_FAILED";
  const killTimer = setTimeout(() => {
    failCode = "TOO_LONG";
    job.status = "error";
    job.error = "That took too long and was stopped. Please try again.";
    stopTree(current);
  }, STICKER_JOB_TIMEOUT_MS);
  void (async () => {
    const output = path.join(tmpDir, CLIP_NAME);
    const track = (c: ChildProcess | null) => (current = c);
    let made = await makeClip(input, output, opts.clip, track, `job ${id}`);
    fsp.rm(input, { force: true }).catch(() => {});
    let dubFailed = false;
    if (made && dubPath && job.status !== "error") {
      made = await applyDub(output, dubPath, opts.clip.length, opts.clip.keepOriginal === true, track, `job ${id}`);
      dubFailed = !made;
      // The voice is in the clip now, or was not wanted. Either way the
      // recording itself is not kept.
      fsp.rm(dubPath, { force: true }).catch(() => {});
    }
    if (made && job.status !== "error") {
      Object.assign(job, await makeWhatsAppSticker(output, tmpDir, opts.clip.length, opts.owner, track, `job ${id}`));
    }
    clearTimeout(killTimer);
    if (job.status !== "error") {
      if (made) {
        job.filePath = output;
        job.filename = stickerFilename(opts.title);
        job.percent = 100;
        job.status = "done";
      } else {
        job.status = "error";
        job.error = dubFailed ? DUB_FAILED : CLIP_FAILED;
      }
    }
    if (job.status === "error") fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    logResult(job, { site: "Sticker upload", mode: "video", tries: 1, code: failCode });
    releaseOnce();
  })();
  return id;
}

export function startJob(opts: StartJobOptions): string {
  const { id, job, tmpDir, releaseOnce } = openJob(opts.owner);
  // The visitor's voice stays in its own folder, not this job's: a retry
  // clears the job's folder, and the output picker below takes the first file
  // in it, and the voice must be neither deleted by the one nor picked by the
  // other. The folder is removed when the job ends, whichever way it ends.
  const claimedDub = opts.mode === "video" ? opts.dub : undefined;
  const dubPath = claimedDub?.file ?? null;

  const outputTemplate = path.join(tmpDir, "file.%(ext)s");
  // The same YouTube hardening the lookup uses: without matching player
  // clients and proxy/retry flags, a download can fail even after the info
  // lookup succeeded.
  const hardeningWith = (proxyFlags: string[]) => [
    ...EXTRACTOR_ARGS,
    ...networkArgs(),
    ...siteArgs(opts.url),
    ...proxyFlags,
  ];
  // A video-only stream (YouTube serves HD only as separate video + audio)
  // gets the best audio muxed in, so the saved file always has sound. Prefer
  // m4a audio so an MP4 pick stays a clean, widely-playable MP4; fall back to
  // any audio, then to the bare stream if the site has no separate audio.
  // Formats that already carry audio are downloaded as-is (no double track).
  // Facebook can hand a second reading of the page a different format list (see
  // reusesLookup). Should a download ever have to read it again, the best of
  // what is there beats failing over a format id that address was not given.
  const lastResort = reusesLookup(opts.url) ? "/bv*+ba/b" : "";
  const videoFormat =
    opts.mode === "video" && opts.hasAudio === false
      ? `${opts.formatId}+bestaudio[ext=m4a]/${opts.formatId}+bestaudio/${opts.formatId}${lastResort}`
      : opts.mode === "video"
        ? `${opts.formatId}${lastResort}`
        : "";
  const mergeArgs =
    opts.mode === "video" && opts.hasAudio === false
      ? ["--merge-output-format", "mp4"]
      : [];
  // M4A is taken as-is where possible (no re-encode, so no quality lost);
  // MP3 is encoded at the rate the visitor picked, defaulting to best.
  const audioFormat = opts.mode === "audio" ? (opts.audioFormat ?? "mp3") : "mp3";
  const audioQuality =
    opts.mode === "audio" && opts.bitrate ? `${opts.bitrate}K` : "0";
  // Where yt-dlp is told to get the video from. With a metadata file it reuses
  // the links already extracted instead of asking the site again, which is
  // what lets the media be fetched without the proxy that the extraction
  // needed.
  const sourceArgs = (infoJson: string | null) =>
    infoJson ? ["--load-info-json", infoJson] : ["--", opts.url];

  const buildArgs = (proxyFlags: string[], infoJson: string | null = null) =>
    opts.mode === "audio"
      ? [
          "-x",
          "--audio-format",
          audioFormat,
          "--audio-quality",
          audioQuality,
          "--newline",
          "--no-playlist",
          "--no-warnings",
          "--ffmpeg-location",
          FFMPEG_DIR,
          ...hardeningWith(proxyFlags),
          "-o",
          outputTemplate,
          ...sourceArgs(infoJson),
        ]
      : [
          "-f",
          videoFormat,
          ...mergeArgs,
          "--newline",
          "--no-playlist",
          "--no-warnings",
          "--ffmpeg-location",
          FFMPEG_DIR,
          ...hardeningWith(proxyFlags),
          "-o",
          outputTemplate,
          ...sourceArgs(infoJson),
        ];

  let current: ReturnType<typeof spawn> | null = null;
  let stderrTail = "";
  // One sticky proxy session for the whole job. proxyArgs mints a new session
  // on every call, and a link signed for one session's address is refused
  // from another's, so extraction and any proxied fetch must share one.
  //
  // Empty when the lookup established this site answers without a proxy. That
  // matters for more than cost: whichever address fetched the links is the
  // address they are signed for, so extraction and the media fetch have to
  // agree. Extracting directly and then falling back to the proxy for the
  // media would present links from one address while connecting from another.
  // Same fingerprint the lookup used, or this asks a different question and gets
  // a different answer: without it the verdict never matches, every download
  // goes direct, and the links signed for the proxy's address are presented from
  // ours.
  //
  // With the WARP pool, the exit the lookup used, so the download presents
  // links from the address that fetched them; otherwise the next healthy one.
  // Undefined when there is no pool, which means the single configured proxy.
  const direct = shouldTryDirect(safeHost(opts.url), extractorFingerprint());
  const host = safeHost(opts.url);
  // A YouTube lookup that only Tor answered (see region-exit.ts) is followed
  // there even when the server's own address is thought to work: its links
  // are signed for the circuit's address.
  const savedExit = infoExit(opts.url);
  const followRegion = isYouTube(opts.url) && isRegionExit(savedExit);
  let currentExit: string | undefined = followRegion
    ? savedExit
    : direct
      ? undefined
      : (savedExit ?? pickExit([], undefined, host));
  const triedExits: string[] = currentExit ? [currentExit] : [];
  // Proxy flags for one exit. A site off the proxy list gets none from
  // proxyArgs, so once it has proved it needs an exit it is given one outright.
  const onList = hostNeedsProxy(opts.url);
  const exitArgs = (exit?: string) => (onList ? proxyArgs(opts.url, exit) : forceProxyArgs(opts.url, exit));
  let jobProxy = followRegion ? exitArgs(currentExit) : direct ? [] : proxyArgs(opts.url, currentExit);
  // A site off the list whose lookup only worked through a pool exit, such as
  // a Facebook reel held back from this address: the download reads from the
  // same exit rather than finding out the hard way.
  const lookupExit = onList ? undefined : infoExit(opts.url);
  // A link read round an age wall is not downloaded for a visitor whose own
  // country asks for that check (see region-exit.ts). The lookup said so to
  // them already; this covers a download asked for without one, or after
  // somebody else's lookup of the same link.
  const barredByCountry =
    isRegionExit(lookupExit) && !regionExitAllowed(regionKindOf(lookupExit)!, countryOf(opts.owner ?? ""));
  if (lookupExit && !barredByCountry) {
    currentExit = lookupExit;
    triedExits.push(lookupExit);
    jobProxy = exitArgs(lookupExit);
  }
  let triedProxyFallback = false;
  let triedPlainProxy = false;
  // Fresh starts through the proxy, below. Two at most, so a download that
  // keeps failing still ends inside its deadline, and the proxy's address is
  // swapped at most once per download.
  let freshStarts = 0;
  let swappedForJob = false;
  // YouTube can refuse an address for video files while still answering its
  // lookups: on 15 October every download got HTTP 403 while the quality
  // lists kept coming back. A first 403 is usually stale links, which a fresh
  // start fixes. One that survives a fresh start with new links is the
  // address, and only a new one helps.
  //
  // A YouTube download that fetched its own links and still got a 403 is the
  // address. One that used the links the lookup saved (see the start of the job
  // below) may only have stale links, so it first starts again with fresh ones
  // on the same exit, and only a 403 after that counts against the address.
  const mediaRefused = (stderr: string, fromSaved: boolean) =>
    isYouTube(opts.url) && !fromSaved && /HTTP Error 403/i.test(stderr);
  // Which proxy address this download began on. If it changes underneath, the
  // links it holds were signed for an address that is gone.
  const startGeneration = proxyGeneration();

  // The current run's pace, and whether it was stopped for crawling. Reset at
  // the start of every run.
  let pace = new DownloadPace();
  let slowExit = false;
  // Whether the current run goes through an exit at all. A download whose
  // page was read through an exit can still fetch its file directly, and a
  // slow direct fetch is not the exit's fault.
  let runViaExit = false;
  let crawlSwitches = 0;
  let runStartedAt = Date.now();
  // Whether the current run uses links saved by an earlier extraction.
  let savedLinks = false;
  const jobStartedAt = Date.now();

  // What each start fetched and which way, for the record written at the end.
  // Asked now: a download can use up the lookup's saved answer.
  const site = peekExtractorKey(opts.url) ?? undefined;
  const attempts: { route: Route; meter: ByteMeter }[] = [];
  let failCode = "INTERNAL_ERROR";
  let logged = false;
  const recordResult = () => {
    if (logged) return;
    logged = true;
    const moved: Partial<Record<Route, number>> = {};
    for (const a of attempts) moved[a.route] = (moved[a.route] ?? 0) + a.meter.bytes;
    const last = attempts[attempts.length - 1];
    logResult(job, {
      site,
      host: safeHost(opts.url).replace(/^www\./, ""),
      mode: opts.mode,
      route: last?.route,
      moved,
      tries: Math.max(1, attempts.length),
      code: failCode,
    });
  };

  const stopForTime = (message: string) => {
    if (job.status === "error") return;
    failCode = "TOO_LONG";
    job.status = "error";
    job.error = message;
    stopTree(current);
  };

  // One deadline for the whole job, retry included, so a download can never
  // hold its slot indefinitely. At ten minutes a download that is still
  // getting somewhere is given the time its pace says it needs, up to half
  // an hour in all. 17 jobs from 13 to 21 December were stopped at ten
  // minutes: 8 YouTube, 4 ok.ru, and Twitch, VK and on24 recordings.
  let extended = false;
  let killTimer: ReturnType<typeof setTimeout>;
  const checkDeadline = () => {
    const now = Date.now();
    const more =
      extended || extendedJobs < MAX_EXTENDED_JOBS
        ? extraTimeMs({
            now,
            startedAt: jobStartedAt,
            converting: job.status === "converting",
            secondsLeft: job.status === "downloading" ? pace.secondsLeft(now) : null,
          })
        : null;
    if (more !== null) {
      if (!extended) {
        extended = true;
        extendedJobs++;
        console.warn(`[job ${id}] still going at the deadline, given ${Math.round(more / 1000)}s more host=${safeHost(opts.url)}`);
      }
      killTimer = setTimeout(checkDeadline, more);
      return;
    }
    stopForTime("That took too long and was stopped. Try again, or pick a lower quality.");
  };
  killTimer = setTimeout(checkDeadline, JOB_TIMEOUT_MS);

  const finish = () => {
    clearTimeout(killTimer);
    if (extended) {
      extended = false;
      extendedJobs--;
    }
    job.endedAt = Date.now();
    recordResult();
    if (claimedDub) fs.rm(claimedDub.dir, { recursive: true, force: true }, () => {});
    releaseOnce();
  };

  // Drop whatever the failed attempt wrote so the retry starts clean and
  // cannot pick up a half-written file as its result.
  const clearTmp = async () => {
    try {
      for (const f of await fsp.readdir(tmpDir)) {
        // The metadata is what a retry reads its links from, and it cost
        // proxy data to fetch. Clearing it would both break the retry and
        // pay for it twice.
        if (f === INFO_NAME) continue;
        await fsp.rm(path.join(tmpDir, f), { force: true, recursive: true });
      }
    } catch {
      // nothing written yet
    }
  };

  const handleLine = (line: string) => {
    const dl = parseProgress(line);
    if (dl) {
      if (job.status === "error") return;
      job.status = "downloading";
      job.percent = Math.min(99, dl.percent);
      if (slowExit) return;
      const now = Date.now();
      const seconds = pace.update(dl.percent, now, dl.totalBytes);
      const rate = pace.bytesPerSecond(now);
      if (
        currentExit &&
        runViaExit &&
        crawlSwitches < MAX_CRAWL_SWITCHES &&
        isCrawling(seconds, rate) &&
        (isRegionExit(currentExit) ? nextRegionExit(currentExit) !== null : anotherExit(triedExits))
      ) {
        slowExit = true;
        crawlSwitches++;
        console.warn(
          `[job ${id}] pool exit is crawling (${seconds}s left at its average pace${rate === null ? "" : `, ${(rate / 1048576).toFixed(1)} MB/s`}), moving to another`,
        );
        stopTree(current);
        return;
      }
      // Too slow to finish even with the extra time a long download gets:
      // said now, a minute in, rather than after ten minutes of waiting.
      if (cannotFinish({ now, startedAt: jobStartedAt, runStartedAt, secondsLeft: seconds })) {
        console.warn(
          `[job ${id}] stopped early, ${seconds}s left at its average pace${rate === null ? "" : ` (${(rate / 1048576).toFixed(1)} MB/s)`} host=${safeHost(opts.url)}`,
        );
        stopForTime(
          opts.mode === "video"
            ? "This video would take too long to download here. Pick a lower quality, or save the audio only."
            : "This would take too long to download here. Please try again later.",
        );
      }
      return;
    }
    if (line.includes("[ExtractAudio]") || line.includes("[Merger]") || line.includes("[VideoConvertor]")) {
      job.status = "converting";
      job.percent = 99;
    }
  };

  const run = (proxyFlags: string[], infoJson: string | null = null) => {
    pace = new DownloadPace();
    slowExit = false;
    runStartedAt = Date.now();
    savedLinks = infoJson !== null;
    runViaExit = proxyFlags.length > 0;
    const meter = new ByteMeter();
    attempts.push({ route: routeOf(proxyFlags), meter });
    const child = spawn(YTDLP_PATH, buildArgs(proxyFlags, infoJson), {
      windowsHide: true,
      detached: OWN_GROUP,
    });
    current = child;

    // A chunk can end in the middle of a line, so the last piece waits for the
    // rest of it. Cut in two, a file's closing line was read as neither half.
    let partial = "";
    const takeLine = (line: string) => {
      if (!line) return;
      meter.line(line);
      handleLine(line);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (partial + chunk.toString()).split(/\r?\n/);
      partial = lines.pop() ?? "";
      for (const line of lines) takeLine(line);
    });
    child.stdout.on("end", () => {
      takeLine(partial);
      partial = "";
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000);
    });

    child.on("error", (err) => {
      // err.message carries the binary path, so it is logged, not shown.
      console.error(`[job ${id}] spawn failed: ${err.message}`);
      job.status = "error";
      job.error = "Something went wrong on our side. Please try again.";
      fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      finish();
    });

    child.on("close", async (code) => {
      // Read now: the next run resets them.
      const wasSlow = slowExit;
      const fromSaved = savedLinks;
      if (code !== 0) {
        // A rejected proxy login means the sticky session suffix was not
        // understood by the provider, not that the site refused us.
        if (
          !triedPlainProxy &&
          proxyFlags.length > 0 &&
          looksLikeProxyAuthFailure(stderrTail) &&
          job.status !== "error"
        ) {
          triedPlainProxy = true;
          stderrTail = "";
          job.percent = 0;
          console.warn(`[job ${id}] proxy rejected the sticky session, retrying plain`);
          await clearTmp();
          run(plainProxyArgs(), infoJson);
          return;
        }

        // The lookup retries a blocked site through the residential proxy, so
        // the download has to do the same or it fails right after the formats
        // appeared. Partial files from the blocked attempt are cleared first.
        if (
          !triedProxyFallback &&
          proxyFlags.length === 0 &&
          proxyAvailable() &&
          worthProxyRetry(stderrTail) &&
          job.status !== "error"
        ) {
          triedProxyFallback = true;
          stderrTail = "";
          job.percent = 0;
          console.warn(`[job ${id}] blocked direct, retrying via proxy host=${safeHost(opts.url)}`);
          await clearTmp();
          // The same session that extracted, when there is one.
          //
          // forceProxyArgs mints a fresh sticky session, which means a
          // different exit address. The links in the metadata were signed
          // against the address that fetched them, so retrying from a new one
          // is refused every time: the retry that exists to rescue a blocked
          // download was guaranteed to fail whenever it was needed most.
          //
          // With the WARP pool, an exit from it rather than the host's own,
          // which is the one the pool manager takes away to replace whenever
          // YouTube flags it. The exit is recorded so a failure on it can move
          // on to the next one below.
          const fallbackExit =
            jobProxy.length === 0 && poolActive() ? pickExit(triedExits, undefined, host) : undefined;
          if (fallbackExit) {
            currentExit = fallbackExit;
            triedExits.push(fallbackExit);
          }
          const retryProxy =
            infoJson && jobProxy.length > 0 ? jobProxy : forceProxyArgs(opts.url, fallbackExit);
          jobProxy = retryProxy;
          run(retryProxy, infoJson);
          return;
        }

        // A fresh start through the proxy, once. Three ways a proxied download
        // ends up here: the proxy's address was refused, the address was
        // swapped while this was running, or the CDN turned down links that
        // had gone stale. The first needs a new address, all three need new
        // links, and none of them is the visitor's problem to retry.
        //
        // It starts again through the same proxy this attempt used. That is
        // usually jobProxy, but a site off the proxy list gets here through
        // the fallback above, where jobProxy is empty; restarting on jobProxy
        // sent an X download that had just been refused direct straight back
        // to being refused direct.
        //
        // A fresh start that is itself refused can still get a new address.
        // A YouTube download whose stale links were renewed and then met the
        // bot wall used to stop there, because one fresh start was all it had.
        // With the WARP pool, a refused exit is simply left for another healthy
        // one, up to three in all, with no swap to wait for: the manager
        // replaces the bad one in the background.
        // Four with the larger pool; the job's own deadline still bounds them.
        const maxFreshStarts = currentExit ? 4 : 2;
        if (freshStarts < maxFreshStarts && proxyFlags.length > 0 && job.status !== "error") {
          // A crawling exit is treated like a refused one: leave it for another.
          const addressRefused = isAddressRefused(stderrTail) || mediaRefused(stderrTail, fromSaved) || wasSlow;
          // So is an exit that could not be reached or went quiet: the next
          // exit is as good, and the visitor should not be the one to retry.
          // Unlike a refusal, this never swaps the host's own address below,
          // which YouTube is using too. The same goes for a page that came
          // back without the video: some sites answer that per address and per
          // request (Pornhub did, measured 2026-10-19), and the next exit may
          // be given it.
          const answeredNo =
            currentExit !== undefined &&
            /no video formats|cannot parse data|unable to extract|redirection detected/i.test(stderrTail);
          // Through Tor any refusal of the file is the circuit's address:
          // Pornhub answers a link from another address with HTTP 474.
          const onRegion = isRegionExit(currentExit);
          const regionRefused = onRegion && /HTTP Error 4\d\d/i.test(stderrTail);
          // YouTube reading its own page again and finding only thumbnails, or
          // a bot check: the address. Not links the lookup saved, whose 403 is
          // most often only their age and gets fresh links first.
          const youtubeRefused = isYouTube(opts.url) && !fromSaved && youtubeMayAnswerElsewhere(stderrTail);
          const refused =
            addressRefused ||
            (currentExit !== undefined && exitBroke(stderrTail)) ||
            answeredNo ||
            regionRefused ||
            youtubeRefused;
          const stale =
            proxyGeneration() !== startGeneration || /HTTP Error 403/i.test(stderrTail);
          if (refused || stale) {
            freshStarts++;
            let ready = true;
            let nextFlags = proxyFlags;
            // A YouTube download refused on a pool exit goes to Tor next, where
            // its lookup would have gone too (see youtubeMayAnswerElsewhere):
            // on 2026-12-22 the other exits only gave thumbnails as well.
            const nextExit =
              refused && currentExit
                ? onRegion
                  ? (nextRegionExit(currentExit) ?? undefined)
                  : isYouTube(opts.url) && regionExitEnabled()
                    ? regionExit(opts.url, "geo")
                    : pickExit(triedExits, undefined, host)
                : undefined;
            // Out for everyone when the exit itself failed or crawled, or
            // YouTube (what the manager tests with) refused it; otherwise out
            // only for this site, and still there for the rest.
            if (refused && currentExit && !onRegion) {
              if (wasSlow || exitUnreachable(stderrTail) || isYouTube(opts.url)) markExitBad(currentExit);
              else markExitBadFor(host, currentExit);
            }
            if (nextExit) {
              console.warn(`[job ${id}] ${onRegion ? "region exit circuit" : "pool exit"} refused, moving to another`);
              currentExit = nextExit;
              triedExits.push(nextExit);
              jobProxy = exitArgs(nextExit);
              nextFlags = jobProxy;
            } else if (onRegion && refused) {
              // Every circuit this link may use has been refused. Starting
              // again on the last one would only be refused once more.
              ready = false;
            } else if (addressRefused && !onRegion) {
              // No other healthy exit, or no pool at all: swap the single
              // proxy's address. Once per download. If the address it is given
              // is refused too, the swap's own retries are already spent, and
              // another would only keep the visitor waiting.
              if (swappedForJob) {
                ready = false;
              } else {
                swappedForJob = true;
                console.warn(`[job ${id}] proxy address refused, getting a new one`);
                ready = await rotateProxyNow();
              }
            }
            // A swap can take a while, long enough for the job's own deadline
            // to have stopped it in the meantime.
            const stoppedMeanwhile = (job.status as JobStatus) === "error";
            if (ready && !stoppedMeanwhile) {
              console.warn(`[job ${id}] starting again with fresh links host=${safeHost(opts.url)}`);
              stderrTail = "";
              job.percent = 0;
              await clearTmp();
              // The saved metadata holds the old links, so it goes too, and
              // this run reads the page again before downloading.
              await fsp.rm(path.join(tmpDir, INFO_NAME), { force: true });
              run(nextFlags);
              return;
            }
          }
        }

        // Never forward stderr: yt-dlp puts the full proxy URL (credentials
        // and all) in connection errors and temp paths in write errors, and
        // this string is sent straight to the browser over SSE.
        const { category, message } = classifyFailure(stderrTail);
        if (job.status !== "error") failCode = category;
        // The marks are the same safe fingerprint lookups log: which error
        // shapes appeared, never the text. Without them five YouTube failures
        // in two days read only "INTERNAL_ERROR", with nothing to go on.
        console.error(
          `[job ${id}] failed category=${category} exit=${code} url_host=${safeHost(opts.url)} proxied=${proxyFlags.length > 0} marks=${failureFingerprint(stderrTail)} why=${failureReason(stderrTail) || "none"}`,
        );
        // A download that has to extract again meets the same bot wall a
        // lookup does, so it reports a refused proxy address the same way.
        if (proxyFlags.length > 0 && (isAddressRefused(stderrTail) || mediaRefused(stderrTail, fromSaved))) {
          noteProxyRefused(safeHost(opts.url));
        }
        if (job.status !== "error") {
          job.status = "error";
          job.error = message;
        }
        fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        finish();
        return;
      }

      try {
        // The metadata sits in this folder too and is not a download. Left
        // in, it is a candidate result, and the only thing keeping it from
        // being handed to a visitor is that "file.mp4" sorts before it.
        const files = (await fsp.readdir(tmpDir)).filter(
          (f) => !f.endsWith(".part") && !f.endsWith(".ytdl") && f !== INFO_NAME,
        );
        if (files.length === 0) {
          console.error(`[job ${id}] no output file url_host=${safeHost(opts.url)}`);
          failCode = "NO_FILE";
          job.status = "error";
          job.error = "The file couldn't be prepared. Please try another quality.";
          fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
          finish();
          return;
        }
        const filePath = path.join(tmpDir, files[0]);
        const ext = path.extname(files[0]);
        // Some streams are fetched by ffmpeg, which prints no sizes. The
        // finished file is what arrived then.
        if (meter.bytes === 0) meter.wholeFile((await fsp.stat(filePath)).size);
        if (opts.mode === "video" && opts.clip) {
          // The sticker maker wants a few seconds of it, not the whole video.
          job.status = "converting";
          const clipPath = path.join(tmpDir, CLIP_NAME);
          const track = (c: ChildProcess | null) => (current = c);
          let made = await makeClip(filePath, clipPath, opts.clip, track, `job ${id}`);
          let dubFailed = false;
          if (made && dubPath && (job.status as JobStatus) !== "error") {
            made = await applyDub(clipPath, dubPath, opts.clip.length, opts.clip.keepOriginal === true, track, `job ${id}`);
            dubFailed = !made;
          }
          if (made && (job.status as JobStatus) !== "error") {
            fsp.rm(filePath, { force: true }).catch(() => {});
            Object.assign(job, await makeWhatsAppSticker(clipPath, tmpDir, opts.clip.length, opts.owner, track, `job ${id}`));
          }
          // The job's deadline may have stopped it, and said so, while it ran;
          // TypeScript cannot see that happen across the await, hence the cast.
          const stopped = (job.status as JobStatus) === "error";
          if (stopped || !made) {
            if (!stopped) {
              failCode = "CLIP_FAILED";
              job.status = "error";
              job.error = dubFailed ? DUB_FAILED : CLIP_FAILED;
            }
            fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
            finish();
            return;
          }
          job.filePath = clipPath;
          job.filename = stickerFilename(opts.title);
          job.percent = 100;
          job.status = "done";
          finish();
          return;
        }
        job.filePath = filePath;
        job.filename = `${sanitizeFilename(opts.title)}${ext}`;
        job.percent = 100;
        job.status = "done";
        if (currentExit && isYouTube(opts.url)) markExitGood(currentExit);
      } catch {
        job.status = "error";
        job.error = "The file couldn't be prepared. Please try another quality.";
      }
      finish();
    });
  };

  // Reads the page through the proxy and keeps the result.
  //
  // This is the only part of a download the proxy is actually needed for: the
  // platform's bot check looks at the page request, not at the CDN the media
  // comes from. It is about a megabyte against forty for the video.
  //
  // The timeout is the point. An earlier version of this spawned with no
  // deadline of its own, so a proxy connection that opened and then went
  // quiet held the job until the ten minute ceiling and the visitor was told
  // their download took too long. Every spawn here gets its own limit.
  const extractInfo = (): Promise<string | null> =>
    new Promise((resolve) => {
      const target = path.join(tmpDir, INFO_NAME);
      // Collected in memory and written once. Piping to a file and stat-ing it
      // on close is a race: end() returns before the data is flushed, the size
      // reads back as zero, and a perfectly good extraction looks like a
      // failure.
      const chunks: Buffer[] = [];
      let settled = false;
      const done = (value: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };

      const child = spawn(
        YTDLP_PATH,
        [
          "--dump-single-json",
          "--no-playlist",
          "--no-warnings",
          ...EXTRACTOR_ARGS,
          ...networkArgs(),
          ...siteArgs(opts.url),
          ...jobProxy,
          "--",
          opts.url,
        ],
        { windowsHide: true, detached: OWN_GROUP },
      );
      current = child;

      const timer = setTimeout(() => {
        stopTree(child);
        console.warn(`[job ${id}] metadata read timed out, falling back`);
        done(null);
      }, EXTRACT_TIMEOUT_MS);

      child.stdout.on("data", (c: Buffer) => chunks.push(c));
      child.stderr.on("data", (c: Buffer) => {
        stderrTail = (stderrTail + c.toString()).slice(-2000);
      });
      child.on("error", () => done(null));
      child.on("close", (code) => {
        if (code !== 0) return done(null);
        const body = Buffer.concat(chunks);
        if (body.length === 0) return done(null);
        try {
          fs.writeFileSync(target, body);
        } catch {
          return done(null);
        }
        done(target);
      });
    });

  if (barredByCountry) {
    console.log(`[job ${id}] not offered the region exit for this visitor's country host=${host}`);
    failCode = "AGE_CHECK_COUNTRY";
    job.status = "error";
    job.error = AGE_CHECK_COUNTRY_MESSAGE;
    fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    finish();
    return id;
  }

  if (jobProxy.length === 0 && !reusesLookup(opts.url)) {
    // Nothing here goes through the proxy, so there is nothing to save.
    run([]);
    return id;
  }

  // YouTube downloads the file through its exit in one run, using the links
  // the lookup fetched seconds ago through that same exit. Measured on
  // 2026-12-12 with a 1080p video: 6.5 s against 12.4 s for reading the page
  // again, and one request to YouTube per download instead of two, which is
  // what gets an address refused. On 15 October saved links were refused on
  // first use, which is why this once always read the page again; a 403 on
  // saved links now starts again with fresh links on the same exit (see
  // mediaRefused), so the worst case is what every download used to cost.
  // Without saved links for this exit it reads the page itself, as before.
  // The two-step path below exists to fetch media directly when the CDN
  // allows it, which never happens for YouTube.
  if (isYouTube(opts.url)) {
    const saved = infoFor(opts.url, currentExit);
    if (saved !== null) {
      const target = path.join(tmpDir, INFO_NAME);
      try {
        fs.writeFileSync(target, saved);
        console.log(`[job ${id}] host=${safeHost(opts.url)} media=proxied reused`);
        run(jobProxy, target);
        return id;
      } catch {
        // Could not stage it; read the page as before.
      }
    }
    console.log(`[job ${id}] host=${safeHost(opts.url)} media=proxied fresh`);
    run(jobProxy);
    return id;
  }

  void (async () => {
    // The lookup that produced the quality list already extracted all of this,
    // seconds ago, through the same proxy. Re-asking would double the metered
    // cost of every download to answer a question already answered.
    let infoJson: string | null = null;
    const cached = takeInfo(opts.url);
    if (cached) {
      const target = path.join(tmpDir, INFO_NAME);
      try {
        fs.writeFileSync(target, cached);
        infoJson = target;
        console.log(`[job ${id}] reused the lookup's metadata, no second extraction`);
      } catch {
        // Could not stage it; fall through and extract as normal.
      }
    }
    if (!infoJson && threadsPost(opts.url)) {
      const info = await lookUpThreadsInfo(opts.url).catch(() => null);
      if (info) {
        const target = path.join(tmpDir, INFO_NAME);
        try {
          fs.writeFileSync(target, JSON.stringify(info));
          infoJson = target;
        } catch {
          // Could not stage it; the fallback below reports the failure.
        }
      }
    }
    if (!infoJson) infoJson = await extractInfo();
    if (job.status === "error") return finish();

    // Could not read the page. Fall back to the single-stage run, which is
    // what this did before any of this existed and is known to work.
    if (!infoJson) {
      stderrTail = "";
      // Everything goes over the proxy on this path, page and media both.
      return run(jobProxy);
    }

    // Ask the CDN whether it will serve this server directly. YouTube signs
    // its links against the address that requested them, so a link fetched
    // through the proxy is not always valid from here, and that varies by
    // player client. One byte settles it.
    let direct = false;
    try {
      const info = JSON.parse(fs.readFileSync(infoJson, "utf8"));
      const probe = pickProbeUrl(info, opts.mode === "video" ? opts.formatId : null);
      if (probe) direct = await cdnAcceptsDirect(probe);
    } catch {
      // Unreadable metadata means the safe answer, which is the proxy.
    }

    // A Facebook download whose lookup went direct has no proxy to fall back
    // to here, and goes direct whatever the probe said.
    const viaProxy = !direct && jobProxy.length > 0;
    console.log(
      `[job ${id}] host=${safeHost(opts.url)} media=${viaProxy ? "proxied" : "direct"}${cached ? " reused" : ""}`,
    );
    run(viaProxy ? jobProxy : [], infoJson);
  })();

  return id;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120) || "download";
}

// Logs identify a job by the site it targeted, never the full URL, which can
// carry tokens or identifiers in its query string.
function safeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "unknown";
  }
}
