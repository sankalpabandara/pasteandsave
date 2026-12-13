// Songs from Suno.
//
// Since 3 September 2026 Suno limits song downloads on every plan, and the
// audio is locked to anyone who is not signed in: measured on 2026-12-13, the
// clip API names "/api/forbidden" as the audio, cdn1.suno.ai answers 403 for
// both the MP3 and the MP4 even of public songs, and the one open audio file
// is scrambled so that only Suno's own player can play it. That lock is not
// worked around here. What Suno leaves open is listed instead: the cover art,
// the lyrics and the song's details, read from the same public clip API its
// song page uses.
//
// No relative imports, so the tests can load it directly.

export type SunoSong = {
  id: string;
  title: string;
  artist: string | null;
  handle: string | null;
  duration: number | null;
  /** Full size cover, only ever on Suno's own image host. */
  coverUrl: string | null;
  lyrics: string | null;
  /** The style the creator asked for, such as "acoustic children's choir". */
  tags: string | null;
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SONG_PATH = new RegExp(`^/(?:song|embed)/(${UUID})/?$`, "i");
const SHORT_PATH = /^\/s\/([A-Za-z0-9]{4,40})\/?$/;
const PLAYLIST_PATH = new RegExp(`^/playlist/(${UUID})/?$`, "i");
const SUNO_HOST = /^(?:www\.|app\.)?suno\.(?:com|ai)$/i;

export type SunoRef =
  | { kind: "song"; id: string }
  | { kind: "short"; code: string }
  | { kind: "playlist"; id: string };

/** What a Suno address points at, or null when it is not a Suno address. */
export function sunoRef(raw: string): SunoRef | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!SUNO_HOST.test(u.hostname)) return null;
  const song = SONG_PATH.exec(u.pathname);
  if (song) return { kind: "song", id: song[1].toLowerCase() };
  const short = SHORT_PATH.exec(u.pathname);
  if (short) return { kind: "short", code: short[1] };
  const playlist = PLAYLIST_PATH.exec(u.pathname);
  if (playlist) return { kind: "playlist", id: playlist[1].toLowerCase() };
  return null;
}

/** True for any address on Suno's own site, song or not. */
export function isSunoAddress(raw: string): boolean {
  try {
    return SUNO_HOST.test(new URL(raw).hostname);
  } catch {
    return false;
  }
}

/** The song id in the address a short link sends to ("/song/<id>?sh=..."). */
export function songIdFromLocation(location: string | null): string | null {
  if (!location) return null;
  try {
    const u = new URL(location, "https://suno.com");
    if (!SUNO_HOST.test(u.hostname)) return null;
    const m = SONG_PATH.exec(u.pathname);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

const COVER_HOSTS = new Set(["cdn1.suno.ai", "cdn2.suno.ai"]);

function coverFrom(value: unknown, id: string): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    // Only Suno's own image host, and only this song's picture, so nothing in
    // the answer can point a download anywhere else.
    if (u.protocol !== "https:" || !COVER_HOSTS.has(u.hostname)) return null;
    if (!u.pathname.toLowerCase().includes(id) || !/\.(?:jpe?g|png|webp)$/i.test(u.pathname)) return null;
    return `https://${u.hostname}${u.pathname}`;
  } catch {
    return null;
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.replace(/\r\n/g, "\n").trim();
  return t ? t.slice(0, max) : null;
}

export type ClipResult =
  | { ok: true; song: SunoSong }
  | { ok: false; reason: "missing" | "unfinished" | "not-a-song" };

/** Reads the clip API's answer for one song. */
export function songFromClip(body: unknown, id: string): ClipResult {
  if (!body || typeof body !== "object") return { ok: false, reason: "missing" };
  const c = body as Record<string, unknown>;
  if (typeof c.id !== "string" || c.id.toLowerCase() !== id) return { ok: false, reason: "missing" };
  if (c.entity_type !== undefined && c.entity_type !== "song_schema") return { ok: false, reason: "not-a-song" };
  if (c.is_trashed === true) return { ok: false, reason: "missing" };
  if (c.status !== "complete") return { ok: false, reason: "unfinished" };
  const meta = (c.metadata && typeof c.metadata === "object" ? c.metadata : {}) as Record<string, unknown>;
  const duration = typeof meta.duration === "number" && Number.isFinite(meta.duration) ? meta.duration : null;
  return {
    ok: true,
    song: {
      id,
      title: text(c.title, 200) ?? "Suno song",
      artist: text(c.display_name, 100),
      handle: text(c.handle, 100),
      duration,
      coverUrl: coverFrom(c.image_large_url, id) ?? coverFrom(c.image_url, id),
      lyrics: text(meta.prompt, 20_000),
      tags: text(meta.tags, 500) ?? text(c.display_tags, 500),
    },
  };
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

/** Follows a suno.com/s/ short link to the song it names. Never throws. */
export async function resolveShortLink(code: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(`https://suno.com/s/${encodeURIComponent(code)}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": UA },
    });
    await res.arrayBuffer().catch(() => undefined);
    return songIdFromLocation(res.headers.get("location"));
  } catch {
    return null;
  }
}

export type SunoLookup = ClipResult | { ok: false; reason: "unreachable" | "playlist" | "bad-link" };

/** Everything the lookup needs for one Suno address. Never throws. */
export async function lookUpSuno(raw: string, fetchImpl: typeof fetch = fetch): Promise<SunoLookup> {
  const ref = sunoRef(raw);
  if (!ref) return { ok: false, reason: "bad-link" };
  if (ref.kind === "playlist") return { ok: false, reason: "playlist" };
  const id = ref.kind === "song" ? ref.id : await resolveShortLink(ref.code, fetchImpl);
  if (!id) return { ok: false, reason: ref.kind === "short" ? "missing" : "bad-link" };
  try {
    const res = await fetchImpl(`https://studio-api.prod.suno.com/api/clip/${id}`, {
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": UA, Accept: "application/json" },
    });
    if (res.status === 404) {
      await res.arrayBuffer().catch(() => undefined);
      return { ok: false, reason: "missing" };
    }
    if (!res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      return { ok: false, reason: "unreachable" };
    }
    return songFromClip(await res.json(), id);
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}

/** What a visitor is told when a Suno lookup has nothing to show. */
export function sunoFailure(reason: Exclude<SunoLookup, { ok: true }>["reason"]): {
  error: string;
  status: number;
  code: string;
} {
  switch (reason) {
    case "missing":
      return { error: "That Suno song was deleted, made private by its owner, or the link is wrong.", status: 422, code: "MEDIA_REMOVED" };
    case "unfinished":
      return { error: "Suno is still making this song. Try again when it has finished.", status: 422, code: "NO_FORMATS" };
    case "playlist":
      return { error: "That is a Suno playlist. Paste the link of one song from it instead.", status: 400, code: "PLAYLIST_NOT_SUPPORTED" };
    case "not-a-song":
    case "bad-link":
      return { error: "That Suno link isn't a song. Open the song in Suno, tap Share, then Copy Link.", status: 400, code: "SITE_NOT_SUPPORTED" };
    default:
      return { error: "Suno didn't answer just now. Please try again in a minute.", status: 502, code: "UPSTREAM_ERROR" };
  }
}

/** The short line shown over a Suno result, so nobody looks for an MP3 row. */
export const SUNO_NOTICE =
  "Suno locks song audio to its own app, so the MP3 and video can't be saved here. You can save the cover art and the lyrics, and download the audio from your Suno account.";
