// Browser side helpers shared by the downloader and the sticker maker, so a
// pasted link is checked, looked up and explained the same way in both.

import type { Locale } from "@/lib/i18n";
import type { DownloaderText } from "@/i18n";

export type VideoTier = {
  formatId: string;
  ext: string;
  label: string;
  height: number;
  hasAudio: boolean;
  filesize: number | null;
};

export type AudioOption = {
  id: string;
  label: string;
  audioFormat: "mp3" | "m4a";
  bitrate: number | null;
};

export type ImageFormat = {
  formatId: string;
  ext: string;
  label: string;
  filesize: number | null;
};

export type InfoResult = {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  site: string | null;
  video: VideoTier[];
  audio: AudioOption[];
  images: ImageFormat[];
  /** A song's words, for sites that publish them (Suno). */
  lyrics?: string | null;
  /** The style a song was made in (Suno). */
  tags?: string | null;
  /** A line shown over the result, such as why a site has no audio row. */
  notice?: string | null;
};

/**
 * The message for a failed request. English pages show the server's own
 * wording, which can be more specific than the general one for its code;
 * other languages show the translation for the code, since the server only
 * speaks English.
 */
export function apiError(
  data: { error?: unknown; code?: unknown },
  status: number,
  locale: Locale,
  t: DownloaderText,
  fallback: string,
): string {
  if (locale === "en" && typeof data.error === "string") return data.error;
  const code =
    typeof data.code === "string" ? data.code : status === 429 ? "TOO_MANY" : status === 503 ? "BUSY" : "";
  return (code in t.errors ? t.errors[code as keyof DownloaderText["errors"]] : "") || fallback;
}

export function formatDuration(seconds: number | null): string {
  if (!seconds) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// A lookup can be slow (the source site is fetched live), but it must never
// hang forever, without a ceiling a stalled request leaves the spinner
// running with no way out.
export const LOOKUP_TIMEOUT_MS = 120_000;

export type UrlCheck = { url: string } | { error: string };

// Catches the obvious mistakes before spending a slow round trip on them, and
// forgives a pasted address that is missing its https:// prefix.
export function checkUrl(raw: string, t: DownloaderText): UrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { error: t.emptyLink };

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { error: t.notALink };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: t.notHttp };
  }
  // A hostname with no dot is either a typo or a machine on the local
  // network, neither of which is something to download from.
  if (!parsed.hostname.includes(".")) {
    return { error: t.noHost };
  }
  return { url: parsed.toString() };
}

// Wraps fetch with an abort timer so a stalled request surfaces as a real,
// readable error instead of an endless spinner.
export function postJson(path: string, body: unknown): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));
}

// Anything that stops the request reaching a real answer, said plainly.
export function networkErrorMessage(err: unknown, t: DownloaderText): string {
  if (err instanceof DOMException && err.name === "AbortError") return t.tooSlow;
  return t.offline;
}
