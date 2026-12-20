// Judges whether a download is going too slowly to finish, from its average
// pace so far rather than the speed yt-dlp prints at that moment.
//
// yt-dlp's "at 1.31MiB/s ETA 10:50" is close to instantaneous. YouTube files
// arrive in 10 MB pieces, each a new request through the exit, and between
// pieces the printed speed drops for a moment. Measured on 2026-12-12 on a
// 1.4 GB download averaging 13 MB/s: one reading said 1.3 MB/s, ETA 10:50.
// Judged on single readings like that, healthy downloads were stopped as
// crawling, started again on another exit, stopped again, and ran out of
// time: 7 of 65 YouTube downloads failed that way in one day.
//
// No relative imports, so the tests can load this file on its own.

/** How long a file has to be downloading before its pace is judged. */
export const PACE_JUDGE_AFTER_MS = 20_000;

/**
 * A download through a pool exit that would need longer than this at its
 * average pace may be on a crawling exit (see isCrawling).
 */
export const SLOW_ETA_SECONDS = 6 * 60;

/**
 * Below this average a pool exit is crawling. The pool manager's own test
 * passes an exit at 2 MB/s, and a healthy exit gives about 12 MB/s from
 * YouTube (measured 2026-12-12). Judging on time left alone stopped long
 * videos on healthy exits: a 3 GB file at a steady 5 MB/s has ten minutes
 * left, which read as crawling, so it was started again from nothing on the
 * next exit, and the next, until the deadline. Every switch also marked a
 * healthy exit bad for every other visitor.
 */
export const CRAWL_BYTES_PER_SECOND = 2 * 1024 * 1024;

/**
 * The longest a download job may run, however well it is going. The first
 * deadline is ten minutes; a download still making steady progress then is
 * given the time its pace says it needs, up to this.
 */
export const JOB_HARD_CAP_MS = 30 * 60 * 1000;

const UNITS: Record<string, number> = {
  B: 1,
  KIB: 1024,
  MIB: 1024 ** 2,
  GIB: 1024 ** 3,
  TIB: 1024 ** 4,
  KB: 1000,
  MB: 1000 ** 2,
  GB: 1000 ** 3,
  TB: 1000 ** 4,
};

/**
 * Reads one yt-dlp progress line, such as
 * "[download]  12.3% of ~ 1.23GiB at 5.00MiB/s ETA 03:12 (frag 5/100)".
 * totalBytes is null when the line gives no size.
 */
export function parseProgress(line: string): { percent: number; totalBytes: number | null } | null {
  const m = line.match(/\[download\]\s+([\d.]+)%(?:\s+of\s+~?\s*([\d.]+)\s*([KMGT]i?B|B)\b)?/i);
  if (!m) return null;
  const percent = parseFloat(m[1]);
  if (!Number.isFinite(percent)) return null;
  let totalBytes: number | null = null;
  if (m[2] && m[3]) {
    const unit = UNITS[m[3].toUpperCase()];
    const n = parseFloat(m[2]);
    if (unit && Number.isFinite(n) && n > 0) totalBytes = n * unit;
  }
  return { percent, totalBytes };
}

export class DownloadPace {
  private startedAt = 0;
  private startPercent = 0;
  private last = -1;
  private totalBytes: number | null = null;

  /**
   * Records one progress reading and returns the seconds left at the average
   * pace of the current file, or null while it is too early to judge.
   * Infinity means nothing arrived at all since the file started.
   */
  update(percent: number, now: number, totalBytes: number | null = null): number | null {
    // A drop means the next file has started, such as the sound after the
    // picture. Small dips are ignored: estimated sizes can move a little.
    if (this.last < 0 || percent < this.last - 5) {
      this.startedAt = now;
      this.startPercent = percent;
      this.totalBytes = null;
    }
    this.last = percent;
    if (totalBytes !== null) this.totalBytes = totalBytes;
    return this.secondsLeft(now);
  }

  /**
   * Seconds left at the average pace, worked out at `now` rather than at the
   * last reading, so a download that has gone quiet looks slower the longer
   * it stays quiet. null while too early to judge or before any reading.
   */
  secondsLeft(now: number): number | null {
    if (this.last < 0) return null;
    const elapsedMs = now - this.startedAt;
    if (elapsedMs < PACE_JUDGE_AFTER_MS) return null;
    const done = this.last - this.startPercent;
    if (done <= 0) return Infinity;
    return Math.round(((elapsedMs / 1000) * (100 - this.last)) / done);
  }

  /** Average bytes a second for the current file, or null when its size is not known. */
  bytesPerSecond(now: number): number | null {
    if (this.last < 0 || this.totalBytes === null) return null;
    const elapsedMs = now - this.startedAt;
    if (elapsedMs < PACE_JUDGE_AFTER_MS) return null;
    const done = ((this.last - this.startPercent) / 100) * this.totalBytes;
    return Math.max(0, done) / (elapsedMs / 1000);
  }
}

/**
 * Whether a pool exit is crawling: long to go, and slow while getting there.
 * Without a known size only the time left can be judged, as before.
 */
export function isCrawling(secondsLeft: number | null, bytesPerSecond: number | null): boolean {
  if (secondsLeft === null || secondsLeft <= SLOW_ETA_SECONDS) return false;
  if (bytesPerSecond !== null && bytesPerSecond >= CRAWL_BYTES_PER_SECOND) return false;
  return true;
}

/**
 * At a job's deadline, how much longer to let it run, or null to stop it now.
 * A download is given the time its own average pace says it needs, with a
 * margin, when that still ends inside the hard cap. ffmpeg's last step prints
 * no progress, so it is given a few minutes at a time, inside the cap too.
 */
export function extraTimeMs(o: {
  now: number;
  startedAt: number;
  converting: boolean;
  secondsLeft: number | null;
}): number | null {
  const capLeft = o.startedAt + JOB_HARD_CAP_MS - o.now;
  if (capLeft <= 0) return null;
  if (o.converting) return Math.min(capLeft, 5 * 60_000);
  if (o.secondsLeft === null || !Number.isFinite(o.secondsLeft)) return null;
  const need = o.secondsLeft * 1000 * 1.25 + 60_000;
  return need <= capLeft ? need : null;
}

/**
 * Whether a download, a minute into its current run, is so slow it would end
 * well past the hard cap. Better to say so then than at ten minutes.
 */
export function cannotFinish(o: {
  now: number;
  startedAt: number;
  runStartedAt: number;
  secondsLeft: number | null;
}): boolean {
  if (o.secondsLeft === null) return false;
  if (o.now - o.runStartedAt < 60_000) return false;
  return o.now + o.secondsLeft * 1000 > o.startedAt + JOB_HARD_CAP_MS * 1.25;
}
