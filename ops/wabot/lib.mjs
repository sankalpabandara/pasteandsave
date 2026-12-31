// The parts of the sticker bot that do not need a WhatsApp connection, kept
// apart so the site's tests can load them without the bot's dependencies.

import fsp from "node:fs/promises";
import path from "node:path";

// The site writes codes as PASTEANDSAVE= and ten hex digits (see
// src/lib/sticker-codes.ts). People paste it with spaces, in capitals, or
// inside a longer message, so all of that is accepted.
const CODE_IN_TEXT = /PASTEANDSAVE\s*=\s*([0-9a-f]{10})(?![0-9a-z])/i;
const CODE_NAME = /^[0-9a-f]{10}$/;
const CLAIM_LOCK = ".claimed";

/** The code in a message, lower case, or null. */
export function findCode(text) {
  if (typeof text !== "string" || text.length > 2000) return null;
  const match = CODE_IN_TEXT.exec(text);
  return match ? match[1].toLowerCase() : null;
}

/** The text of a message: typed, a reply, or a caption, through the wrappers WhatsApp adds. */
export function messageText(message) {
  let m = message;
  for (let i = 0; i < 4 && m; i++) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.documentWithCaptionMessage?.message ||
      m.editedMessage?.message;
    if (!inner) break;
    m = inner;
  }
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ""
  );
}

// Field numbers WhatsApp uses for a sticker with sound, which the protocol
// definitions shipped with Baileys 7.0.1 do not have yet:
//
//   Message.audioStickerMessage    = 134  (a FutureProofMessage)
//   StickerMessage.audioMessage    = 26   (an AudioMessage)
//
// A tag is the field number shifted left three bits, plus 2 for a
// length-delimited value.
const AUDIO_STICKER_TAG = (134 << 3) | 2; // 1074
const STICKER_AUDIO_TAG = (26 << 3) | 2; // 210

/**
 * Teaches Baileys' generated encoders the two missing fields, in memory. The
 * generated code calls these encoders by looking them up on the same objects
 * each time, so nested messages pick the wrappers up too. Nothing on disk is
 * changed, so reinstalling the package cannot undo it silently: the self
 * check below runs at every start.
 */
export function addSoundStickerFields(proto) {
  const Message = proto.Message;
  if (Message.__soundSticker) return;

  const encodeMessage = Message.encode;
  Message.encode = function encode(m, w) {
    const writer = encodeMessage.call(this, m, w);
    if (m.audioStickerMessage != null) {
      Message.FutureProofMessage.encode(m.audioStickerMessage, writer.uint32(AUDIO_STICKER_TAG).fork()).ldelim();
    }
    return writer;
  };

  const Sticker = Message.StickerMessage;
  const encodeSticker = Sticker.encode;
  Sticker.encode = function encode(m, w) {
    const writer = encodeSticker.call(this, m, w);
    if (m.audioMessage != null) {
      Message.AudioMessage.encode(m.audioMessage, writer.uint32(STICKER_AUDIO_TAG).fork()).ldelim();
    }
    return writer;
  };

  Object.defineProperty(Message, "__soundSticker", { value: true });
}

/**
 * The message content for a sticker that plays sound: the sticker, with the
 * audio inside it, wrapped the way WhatsApp's own app wraps it. context is
 * put on the sticker, which is what a reply's quote attaches to.
 */
export function soundStickerContent(stickerMessage, audioMessage, context) {
  stickerMessage.isAnimated = true;
  stickerMessage.width = 512;
  stickerMessage.height = 512;
  if (context) stickerMessage.contextInfo = context;
  if (!audioMessage) return { stickerMessage };
  stickerMessage.audioMessage = audioMessage;
  return { audioStickerMessage: { message: { stickerMessage } } };
}

// A small protobuf reader, enough to check what the encoder wrote.
function readVarint(buf, at) {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (at >= buf.length) throw new Error("truncated varint");
    const byte = buf[at++];
    value += (byte & 0x7f) * 2 ** shift;
    if (byte < 0x80) return [value, at];
    shift += 7;
    if (shift > 63) throw new Error("varint too long");
  }
}

/** The top level fields of one encoded protobuf message, in order. */
export function readFields(buf) {
  const fields = [];
  let at = 0;
  while (at < buf.length) {
    let key;
    [key, at] = readVarint(buf, at);
    const field = Math.floor(key / 8);
    const wire = key & 7;
    if (wire === 0) {
      let value;
      [value, at] = readVarint(buf, at);
      fields.push({ field, wire, value });
    } else if (wire === 2) {
      let length;
      [length, at] = readVarint(buf, at);
      if (at + length > buf.length) throw new Error("truncated field");
      fields.push({ field, wire, value: buf.subarray(at, at + length) });
      at += length;
    } else if (wire === 1) {
      fields.push({ field, wire, value: buf.subarray(at, at + 8) });
      at += 8;
    } else if (wire === 5) {
      fields.push({ field, wire, value: buf.subarray(at, at + 4) });
      at += 4;
    } else {
      throw new Error(`wire type ${wire}`);
    }
  }
  return fields;
}

function only(fields, number) {
  const found = fields.filter((f) => f.field === number && f.wire === 2);
  if (found.length !== 1) throw new Error(`expected one field ${number}, found ${found.length}`);
  return found[0].value;
}

/**
 * Encodes a sample sound sticker with the patched encoders and walks the
 * bytes back: Message 134 > FutureProofMessage 1 > Message 26 (the sticker)
 * > StickerMessage 26 (its audio) > AudioMessage 1 (the audio's address).
 * Throws with the reason when any step is missing.
 */
export function checkSoundStickerEncoding(proto) {
  const audioUrl = "https://mmg.whatsapp.net/check-audio";
  const content = soundStickerContent(
    { url: "https://mmg.whatsapp.net/check-sticker", mimetype: "image/webp" },
    { url: audioUrl, mimetype: "audio/ogg; codecs=opus", seconds: 5 },
    null,
  );
  const bytes = proto.Message.encode(proto.Message.create(content)).finish();
  const wrapper = only(readFields(bytes), 134);
  const inner = only(readFields(wrapper), 1);
  const sticker = only(readFields(inner), 26);
  const audio = only(readFields(sticker), 26);
  const url = Buffer.from(only(readFields(audio), 1)).toString("utf8");
  if (url !== audioUrl) throw new Error("audio address did not survive encoding");
  return true;
}

/**
 * Takes a waiting sticker for sending. The folder is renamed out of codes/
 * first, so the same code sent twice, or by two people at once, is sent
 * once: only one rename can win. Returns the folder it now lives in, or null
 * when there is no such code or it has run out.
 */
export async function claimSticker(store, code, now = Date.now()) {
  if (!CODE_NAME.test(code)) return null;
  const from = path.join(store, "codes", code);
  const claimed = path.join(store, "claimed");
  await fsp.mkdir(claimed, { recursive: true });
  // A name of its own, so two claims in the same millisecond never aim at
  // one target (on Windows both such renames were seen to succeed).
  const to = path.join(claimed, `${code}-${now}-${Math.random().toString(36).slice(2, 8)}`);
  // A lock file made with exclusive create decides who gets it: only one
  // create can succeed, on every system. A rename alone was not enough on
  // Windows, where two at once could both report success.
  try {
    await (await fsp.open(path.join(from, CLAIM_LOCK), "wx")).close();
  } catch {
    return null;
  }
  try {
    await fsp.rename(from, to);
  } catch {
    await fsp.rm(path.join(from, CLAIM_LOCK), { force: true }).catch(() => {});
    return null;
  }
  try {
    const meta = JSON.parse(await fsp.readFile(path.join(to, "meta.json"), "utf8"));
    if (typeof meta.expiresAt !== "number" || meta.expiresAt < now) throw new Error("expired");
  } catch {
    await fsp.rm(to, { recursive: true, force: true }).catch(() => {});
    return null;
  }
  return to;
}

/**
 * What a waiting code is for, without taking it: "clip" for a Status video,
 * "sticker", or null when there is no such code. A clip must never be sent to
 * the group, so the bot has to know before it claims anything.
 */
export async function codeKind(store, code) {
  if (!CODE_NAME.test(code)) return null;
  try {
    const meta = JSON.parse(await fsp.readFile(path.join(store, "codes", code, "meta.json"), "utf8"));
    return meta.kind === "clip" ? "clip" : "sticker";
  } catch {
    return null;
  }
}

/**
 * The message for a Status clip. The size and length are stated because
 * Baileys leaves them out for videos: a phone that has to work them out
 * decodes the clip, and may then compress it again on the way to Status.
 * There is no caption, since a forwarded one would show on the Status.
 */
export function clipContent(file, meta, jpegThumbnail) {
  const content = {
    video: { url: file },
    mimetype: "video/mp4",
    width: meta.width,
    height: meta.height,
    seconds: Math.max(1, Math.round(meta.seconds)),
  };
  if (jpegThumbnail) content.jpegThumbnail = jpegThumbnail;
  return content;
}

/** The phone number in a WhatsApp id such as 94770000000:3@s.whatsapp.net, or null. */
export function numberOf(id) {
  return /^([1-9][0-9]{7,14})(?::[0-9]+)?@s\.whatsapp\.net$/.exec(id || "")?.[1] ?? null;
}

/** Puts a claimed sticker back, when sending it failed, so the code can be sent again. */
export async function releaseSticker(store, claimedDir, code) {
  try {
    await fsp.rm(path.join(claimedDir, CLAIM_LOCK), { force: true });
    await fsp.rename(claimedDir, path.join(store, "codes", code));
  } catch {
    await fsp.rm(claimedDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Counts each sender's requests in a sliding window. A person who pastes the
 * same message ten times, or a script, is slowed down before WhatsApp
 * notices a flood from this number.
 */
export class SenderLimit {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  recent(sender, now = Date.now()) {
    const recent = (this.hits.get(sender) || []).filter((t) => now - t < this.windowMs);
    this.hits.set(sender, recent);
    return recent;
  }

  /** Whether one more would still be within the limit, without counting it. */
  allowed(sender, now = Date.now()) {
    return this.recent(sender, now).length < this.max;
  }

  /** Counts one, whatever the limit says. */
  record(sender, now = Date.now()) {
    this.recent(sender, now).push(now);
    this.prune(now);
  }

  /** Counts one if within the limit, and says whether it was. */
  take(sender, now = Date.now()) {
    if (!this.allowed(sender, now)) return false;
    this.record(sender, now);
    return true;
  }

  prune(now) {
    if (this.hits.size <= 5000) return;
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key);
    }
  }
}
