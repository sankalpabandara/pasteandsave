// Threads posts. yt-dlp has no Threads extractor, so every Threads link was
// told "That link isn't from a site we can download from" (3 in the log by
// 2026-12-22), and the post page is an empty shell until its scripts run.
//
// The embed page is not. Measured on 2026-12-22 from the server, signed out:
// /@espn/post/<code>/embed answers 45 KB of plain HTML holding a <video> with
// its <source> on Instagram's CDN, the post text and the author, as long as the
// request carries the headers a browser sends. That file downloads straight
// from the server at about 2 MB/s, with no tie to the address that read it.
//
// The answer is written in the shape yt-dlp itself prints, so the rest of the
// site treats it like any other lookup: the quality list is built from it, and
// the download replays it with --load-info-json (see reusesLookup in jobs.ts),
// which yt-dlp accepts for a video or an MP3 alike (tested the same day).
//
// No other module is imported here, so the tests can load this file as it is.

const HOSTS = /^(?:www\.)?threads\.(?:com|net)$/i;
const POST_PATH = /^\/@([\w.]{1,40})\/post\/([\w-]{6,40})(?:\/(?:media|embed)?)?\/?$/;

export type ThreadsPost = { user: string; code: string };

/** The author and code of a Threads post address, or null for anything else. */
export function threadsPost(rawUrl: string): ThreadsPost | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!HOSTS.test(u.hostname)) return null;
    const m = POST_PATH.exec(u.pathname);
    return m ? { user: m[1]!, code: m[2]! } : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const n = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

export type ThreadsEmbed = { videos: string[]; text: string };

/**
 * The video files and post text in an embed page. Only https files on Meta's
 * own CDNs are kept: the page is someone else's HTML, and whatever it names is
 * fetched by the server.
 */
export function parseThreadsEmbed(html: string): ThreadsEmbed {
  const videos: string[] = [];
  for (const block of html.matchAll(/<video\b[^>]*>([\s\S]*?)<\/video>/gi)) {
    const src = /<source\b[^>]*\bsrc="([^"]+)"/i.exec(block[1] ?? "")?.[1];
    if (!src) continue;
    const url = decode(src);
    try {
      const u = new URL(url);
      if (u.protocol === "https:" && /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/i.test(u.hostname)) {
        if (!videos.includes(url)) videos.push(url);
      }
    } catch {
      // not a usable address
    }
  }
  let text = "";
  const start = html.indexOf('class="BodyTextContainer"');
  if (start !== -1) {
    const open = html.indexOf(">", start) + 1;
    const stop = html.slice(open).search(/class="[^"]*MediaContainer|class="[^"]*MediaScroller/);
    const end = stop >= 0 ? open + stop : open + 4000;
    text = decode(
      html
        .slice(open, end)
        .replace(/<[^>]*>/g, " ")
        .replace(/<[^>]*$/, ""),
    )
      .replace(/\s+/g, " ")
      .trim();
  }
  return { videos, text };
}

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
};

/** The fields of yt-dlp's own JSON this answer fills in. */
export type ThreadsInfo = {
  id: string;
  title: string;
  extractor: string;
  extractor_key: string;
  webpage_url: string;
  original_url: string;
  uploader: string;
  thumbnail: null;
  formats: { format_id: string; url: string; ext: string; protocol: string; format_note?: string }[];
};

/** The post as a yt-dlp style answer, from the post text and its videos. */
export function threadsInfo(post: ThreadsPost, embed: ThreadsEmbed): ThreadsInfo {
  const several = embed.videos.length > 1;
  const title = embed.text ? embed.text.slice(0, 120) : `Threads video by @${post.user}`;
  const page = `https://www.threads.com/@${post.user}/post/${post.code}`;
  return {
    id: post.code,
    title,
    extractor: "threads",
    extractor_key: "Threads",
    webpage_url: page,
    original_url: page,
    uploader: post.user,
    thumbnail: null,
    formats: embed.videos.map((url, i) => ({
      format_id: `video-${i + 1}`,
      url,
      ext: "mp4",
      protocol: "https",
      ...(several ? { format_note: `Video ${i + 1}` } : {}),
    })),
  };
}

/**
 * Reads a Threads post. Errors are worded the way yt-dlp words them, so the
 * visitor gets the same answers as for any other site: a deleted post, or a
 * post with no video.
 */
export async function lookUpThreadsInfo(rawUrl: string): Promise<ThreadsInfo> {
  const post = threadsPost(rawUrl);
  if (!post) throw new Error("ERROR: Unsupported URL");
  const res = await fetch(`https://www.threads.com/@${post.user}/post/${post.code}/embed`, {
    headers: HEADERS,
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) throw new Error("ERROR: [Threads] This post has been deleted");
  if (!res.ok) throw new Error(`ERROR: [Threads] Unable to download webpage: HTTP Error ${res.status}`);
  const html = await res.text();
  const embed = parseThreadsEmbed(html);
  if (embed.videos.length === 0) throw new Error("ERROR: [Threads] No video formats found!");
  return threadsInfo(post, embed);
}
