// How much data a download really moved, and which way it went.
//
// The admin panel used to show a guess: 120 MB for every video and 12 MB for
// every MP3, added again each time a download was started over. On 2026-12-24
// it read 297 downloads and 27 GB for a day with 261 of them. yt-dlp prints
// the size of every file it fetches, so this adds those up instead.
//
// No relative imports, so the tests can load this file on its own.

/**
 * How a download reached the site.
 *
 * direct: from the server's own address.
 * warp: through one of the free Cloudflare WARP exits.
 * tor: through the Tor client on the server, also free.
 * proxy: any other proxy, such as a paid one or the home relay.
 */
export type Route = "direct" | "warp" | "tor" | "proxy";

export const ROUTES: readonly Route[] = ["direct", "warp", "tor", "proxy"];

/** The route the given yt-dlp flags send a run down. */
export function routeOf(flags: readonly string[]): Route {
  const at = flags.indexOf("--proxy");
  const url = at >= 0 ? (flags[at + 1] ?? "") : "";
  if (!url) return "direct";
  if (/_session-tor@|^socks5h?:\/\/(?:[^@/]*@)?(?:127\.0\.0\.1|localhost):9050\b/i.test(url)) return "tor";
  // The WARP pool answers on 40000 (the host's own) and the ports after it.
  if (/^socks5h?:\/\/(?:127\.0\.0\.1|localhost):400\d\d\b/i.test(url)) return "warp";
  return "proxy";
}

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

function sizeOf(number: string, unit: string): number | null {
  const n = parseFloat(number);
  const u = UNITS[unit.toUpperCase()];
  return u && Number.isFinite(n) && n >= 0 ? n * u : null;
}

/**
 * Adds up what one yt-dlp run fetched, from the lines it prints.
 *
 * A run can fetch several files, picture and sound for most HD videos, and
 * each starts its own count from 0%. A run that is stopped half way counts for
 * the part that arrived, because that much really was moved.
 */
export class ByteMeter {
  private finished = 0;
  private file = 0;
  private total: number | null = null;
  private percent = 0;

  line(text: string): void {
    if (!text.includes("[download]")) return;
    if (/\[download\]\s+Destination:/i.test(text)) {
      this.next();
      return;
    }
    const m = text.match(/\[download\]\s+([\d.]+)%(?:\s+of\s+~?\s*([\d.]+)\s*([KMGT]i?B|B)\b)?/i);
    if (m) {
      const percent = parseFloat(m[1]);
      if (!Number.isFinite(percent)) return;
      // A big drop means the next file began and its name was not seen.
      if (percent < this.percent - 50) this.next();
      this.percent = percent;
      if (m[2] && m[3]) this.total = sizeOf(m[2], m[3]) ?? this.total;
      if (this.total !== null) this.file = (Math.min(100, percent) / 100) * this.total;
      return;
    }
    // A file whose size is not known yet: "[download]   12.34MiB at 5.00MiB/s".
    const plain = text.match(/\[download\]\s+([\d.]+)\s*([KMGT]i?B|B)\s+at\b/i);
    if (plain) this.file = sizeOf(plain[1], plain[2]) ?? this.file;
  }

  private next(): void {
    this.finished += this.file;
    this.file = 0;
    this.total = null;
    this.percent = 0;
  }

  /** For a run that printed no sizes: the finished file stands in for them. */
  wholeFile(bytes: number): void {
    this.finished = bytes;
    this.file = 0;
  }

  /** Everything fetched so far, in bytes. */
  get bytes(): number {
    return Math.round(this.finished + this.file);
  }
}
