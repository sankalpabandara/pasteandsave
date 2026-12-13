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

export class DownloadPace {
  private startedAt = 0;
  private startPercent = 0;
  private last = -1;

  /**
   * Records one progress reading and returns the seconds left at the average
   * pace of the current file, or null while it is too early to judge.
   * Infinity means nothing arrived at all since the file started.
   */
  update(percent: number, now: number): number | null {
    // A drop means the next file has started, such as the sound after the
    // picture. Small dips are ignored: estimated sizes can move a little.
    if (this.last < 0 || percent < this.last - 5) {
      this.startedAt = now;
      this.startPercent = percent;
    }
    this.last = percent;
    const elapsedMs = now - this.startedAt;
    if (elapsedMs < PACE_JUDGE_AFTER_MS) return null;
    const done = percent - this.startPercent;
    if (done <= 0) return Infinity;
    return Math.round(((elapsedMs / 1000) * (100 - percent)) / done);
  }
}
