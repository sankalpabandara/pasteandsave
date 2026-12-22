// Turns a pasted link into the address to read: a Bing result or Bing video
// page into the video's own address (bing-video.ts), then any share link into
// its canonical form (share-links.ts). Both API routes resolve through here, so
// a lookup and its download agree on one address.
//
// Kept apart from share-links.ts, which the tests load as it is and so cannot
// import other files.

import { resolveBingVideo } from "./bing-video";
import { isSafeUrl } from "./ip-guard";
import { resolveShareLink } from "./share-links";

/** The address to read instead of rawUrl, or null to read rawUrl itself. */
export async function resolveLink(rawUrl: string): Promise<string | null> {
  // A Bing click link names its target itself, so anybody can make one that
  // points anywhere. The target is held to the same check a pasted link is.
  const bing = await resolveBingVideo(rawUrl);
  const fromBing = bing && isSafeUrl(bing) ? bing : null;
  const start = fromBing ?? rawUrl;
  return (await resolveShareLink(start)) ?? fromBing;
}
