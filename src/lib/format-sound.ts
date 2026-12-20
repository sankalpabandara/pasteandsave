// Whether a video's format list shows it has no sound at all.
//
// A blank audio codec usually means the site never said, so the lookup counts
// it as sound (see hasAudio in the info route). Facebook leaves its plain sd
// and hd files blank either way. When it also lists separate streams, sound
// comes as a stream of its own, with its codec named (checked 2026-12-21: a
// video with sound listed mp4a.40.29 beside its video only streams). So a list
// with video only streams and no named audio anywhere is a silent video, and
// its blank sd and hd files are silent too. Offering MP3 for one ended in
// "The file couldn't be prepared" after a full download, then a second full
// download through the proxy.
//
// Kept to Meta's sites, where that layout was checked. Elsewhere a blank
// codec may well be the only place the sound is.
//
// No relative imports, so the tests can load this file on its own.

type FormatCodecs = { vcodec?: string | null; acodec?: string | null; ext?: string | null };

export function soundKnownMissing(formats: FormatCodecs[]): boolean {
  const named = (c: string | null | undefined): c is string => typeof c === "string" && c !== "";
  const declaresSound = formats.some((f) => named(f.acodec) && f.acodec !== "none");
  const videoOnly = formats.some((f) => named(f.vcodec) && f.vcodec !== "none" && f.acodec === "none");
  return videoOnly && !declaresSound;
}

/** Sites whose format lists follow the layout above (yt-dlp extractor keys). */
export function soundLayoutKnown(extractorKey: string | null | undefined): boolean {
  return /^(?:facebook|instagram)/i.test(extractorKey ?? "");
}
