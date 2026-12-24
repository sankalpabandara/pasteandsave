// Small helpers shared by the status page, its JSON and its Markdown, so the
// three describe a site the same way. No imports, so the tests can load it.

/** The downloader page for a status row, when the site has one. */
const TOOL_FOR: Record<string, string> = {
  youtube: "youtube-video-downloader",
  tiktok: "tiktok-video-downloader",
  instagram: "instagram-video-downloader",
  facebook: "facebook-video-downloader",
  x: "twitter-video-downloader",
  pinterest: "pinterest-video-downloader",
  vimeo: "vimeo-video-downloader",
  dailymotion: "dailymotion-video-downloader",
  soundcloud: "soundcloud-mp3-downloader",
  reddit: "reddit-video-downloader",
  linkedin: "linkedin-video-downloader",
};

export function toolPageFor(slug: string): string | null {
  return TOOL_FOR[slug] ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "11 Dec 2026, 08:05 UTC". Always UTC, so the server and the reader agree. */
export function formatChecked(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "3 minutes ago", "5 hours ago", "2 days ago". */
export function formatAgo(now: number, then: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 90) return "Just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} hours ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** 0.884 becomes "88%". Rounds down so a site never reads as better than it is. */
export function pct(rate: number | null): string {
  if (rate === null) return "No checks";
  return `${Math.floor(rate * 100)}%`;
}
