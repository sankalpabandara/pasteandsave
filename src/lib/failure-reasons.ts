// What each failure code means, in words, and whose side it is on.
//
// The panel used to print the codes themselves next to one long note about two
// of them. The question it has to answer is whether something needs fixing
// here, and a private video or a link to a shop is not that.
//
// No relative imports, so the tests can load this file on its own.

export type Side = "ours" | "link";

export type Reason = { label: string; side: Side; note: string };

const REASONS: Record<string, Reason> = {
  // Links that could not be read.
  UPSTREAM_BLOCKED: {
    label: "The site refused our server",
    side: "ours",
    note: "The site turned away every address the server tried.",
  },
  EXTRACTOR_TIMEOUT: {
    label: "The site took too long to answer",
    side: "ours",
    note: "Reading the link ran out of time.",
  },
  RELAY_DOWN: {
    label: "Our connection to the site was down",
    side: "ours",
    note: "No working exit was free at that moment. See Connections.",
  },
  NO_FORMATS: {
    label: "The page came back without a video",
    side: "ours",
    note: "The site answered but left the video out, often because of the address it saw.",
  },
  UNKNOWN: {
    label: "An error we do not recognise yet",
    side: "ours",
    note: "The server log has the marks for each one.",
  },
  BUSY: {
    label: "The server was full",
    side: "ours",
    note: "More links were waiting than it can check at once.",
  },
  AGE_CHECK_REGION: {
    label: "The site wants proof of age in France",
    side: "ours",
    note: "The server is in France, where some adult sites ask for an age check.",
  },
  SITE_UNAVAILABLE_HERE: {
    label: "The site is closed to the server's country",
    side: "ours",
    note: "Only an address in another country changes this.",
  },
  AGE_CHECK_COUNTRY: {
    label: "Age check in the visitor's own country",
    side: "link",
    note: "The visitor's country asks for proof of age, so we do not go round it.",
  },
  UNSUPPORTED_SITE: {
    label: "Not a site or link we can read",
    side: "link",
    note: "On a site we do support, a rise here usually means its links changed shape.",
  },
  SITE_NOT_SUPPORTED: {
    label: "A site we do not support",
    side: "link",
    note: "Known, and turned down on purpose.",
  },
  PLAYLIST_NOT_SUPPORTED: { label: "A playlist, not one song", side: "link", note: "One song from it works." },
  UPSTREAM_ERROR: { label: "The site did not answer", side: "ours", note: "It may only have been busy." },
  NOT_MEDIA: { label: "No video in the link", side: "link", note: "A document or a plain page." },
  GEO_BLOCKED: {
    label: "The owner blocks some countries",
    side: "link",
    note: "The video is not offered where the server is, or anywhere it tried.",
  },
  MEDIA_REMOVED: { label: "The video was removed", side: "link", note: "Deleted by its owner or the site." },
  PRIVATE: { label: "The video is private", side: "link", note: "Only its owner's audience can see it." },
  LOGIN_REQUIRED: { label: "Needs a sign in", side: "link", note: "Shown only to people signed in to the site." },
  LOGIN_ONLY: { label: "Needs a sign in", side: "link", note: "Shown only to people signed in to the site." },
  AGE_RESTRICTED: { label: "Age limited video", side: "link", note: "The site shows it only to signed in adults." },
  EMBED_ONLY: { label: "Plays only on its own page", side: "link", note: "The owner limited where it can play." },
  DRM_PROTECTED: { label: "Copy protected", side: "link", note: "Locked by the site. We do not unlock these." },
  LIVE_NOW: { label: "Still live", side: "link", note: "It can be saved once the stream has ended." },
  NOT_STARTED: { label: "Not shown yet", side: "link", note: "A premiere or a live stream that has not started." },
  MEMBERS_ONLY: { label: "For paying members only", side: "link", note: "YouTube Music Premium, or members of one channel." },
  LINK_CUT_SHORT: { label: "The link was cut short", side: "link", note: "Part of it was lost when it was copied." },
  SHARE_LINK_DEAD: { label: "The share link no longer works", side: "link", note: "It leads nowhere now." },

  // Downloads that started and did not finish.
  PROXY_UNAVAILABLE: {
    label: "Our connection to the site was down",
    side: "ours",
    note: "No working exit was free at that moment. See Connections.",
  },
  NETWORK_FAILED: { label: "The connection broke off", side: "ours", note: "The file stopped part way." },
  CONVERSION_FAILED: { label: "The file could not be made", side: "ours", note: "ffmpeg could not finish it." },
  INTERNAL_ERROR: {
    label: "An error we do not recognise yet",
    side: "ours",
    note: "The server log has the marks for each one.",
  },
  NO_FILE: { label: "No file came out", side: "ours", note: "The download ended without leaving a file." },
  CLIP_FAILED: { label: "The sticker clip could not be cut", side: "ours", note: "The video itself arrived." },
  TOO_LONG: {
    label: "Too slow, so it was stopped",
    side: "ours",
    note: "It would have run past the time a download may take.",
  },
  MEDIA_UNAVAILABLE: { label: "The video was removed", side: "link", note: "Gone between the check and the download." },
  PRIVATE_OR_LOGIN_REQUIRED: { label: "Needs a sign in", side: "link", note: "Private, or for signed in people only." },
  FORMAT_UNAVAILABLE: { label: "That quality was gone", side: "ours", note: "The site gave a different list the second time." },
  NO_AUDIO: { label: "The video has no sound", side: "link", note: "MP3 was asked for, and there is nothing to make it from." },
};

/** What a code means. A code this file has not met counts as ours to look at. */
export function reasonOf(code: string | undefined): Reason {
  const known = code ? REASONS[code] : undefined;
  if (known) return known;
  return code
    ? { label: code.toLowerCase().replace(/_/g, " "), side: "ours", note: "A new kind of failure, not described yet." }
    : REASONS.UNKNOWN!;
}

export function isOurs(code: string | undefined): boolean {
  return reasonOf(code).side === "ours";
}

export const KNOWN_CODES: readonly string[] = Object.keys(REASONS);
