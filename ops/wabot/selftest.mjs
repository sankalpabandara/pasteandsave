// Checks, against the installed Baileys, that a sticker with sound survives
// every step the bot puts it through before it goes on the wire: building
// the message, then encoding it. Run after installing or updating:
//
//   node selftest.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateWAMessageContent, generateWAMessageFromContent, proto } from "baileys";
import {
  checkSoundStickerEncoding,
  clipContent,
  readFields,
  soundStickerContent,
  statusVerdict,
  testClip,
} from "./lib.mjs";

checkSoundStickerEncoding(proto);

const sticker = proto.Message.StickerMessage.fromObject({ url: "https://mmg.whatsapp.net/s", mimetype: "image/webp" });
const audio = proto.Message.AudioMessage.fromObject({ url: "https://mmg.whatsapp.net/a", seconds: 5 });
const quote = { stanzaId: "ABC", participant: "1@s.whatsapp.net", quotedMessage: { conversation: "PASTEANDSAVE=0123456789" } };
const built = generateWAMessageFromContent("1@g.us", soundStickerContent(sticker, audio, quote), {
  userJid: "2@s.whatsapp.net",
});
const bytes = proto.Message.encode(built.message).finish();

const top = readFields(bytes);
assert.equal(top.length, 1, "only the sound sticker wrapper at the top");
assert.equal(top[0].field, 134);
const inner = readFields(readFields(top[0].value).find((f) => f.field === 1).value);
const stickerFields = readFields(inner.find((f) => f.field === 26).value);
const audioFields = readFields(stickerFields.find((f) => f.field === 26 && f.wire === 2).value);
assert.equal(Buffer.from(audioFields.find((f) => f.field === 1).value).toString(), "https://mmg.whatsapp.net/a");
assert.ok(stickerFields.some((f) => f.field === 13 && f.value === 1), "marked animated");
assert.ok(stickerFields.some((f) => f.field === 17), "carries the quote");

// A silent video makes a plain animated sticker, with no wrapper.
const plain = generateWAMessageFromContent(
  "1@g.us",
  soundStickerContent(proto.Message.StickerMessage.fromObject({ url: "x" }), null, null),
  { userJid: "2@s.whatsapp.net" },
);
assert.deepEqual(
  readFields(proto.Message.encode(plain.message).finish()).map((f) => f.field),
  [26],
);

// A Status clip states its size and length, keeps its caption, and carries the streaming data
// WhatsApp's own apps attach to a video (10 bytes for each 64 KiB).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wabot-selftest-"));
const clip = path.join(dir, "clip.mp4");
const box = (type, size) => {
  const b = Buffer.alloc(size);
  b.writeUInt32BE(size);
  b.write(type, 4, "latin1");
  return b;
};
fs.writeFileSync(clip, Buffer.concat([box("ftyp", 28), box("moov", 1000), box("mdat", 200_000)]));
const sentClip = await generateWAMessageContent(
  clipContent({ file: clip, width: 1152, height: 1920, seconds: 29.8, caption: "Kandy 😀\nday one" }, "/9j/4AAQ"),
  { upload: async () => ({ mediaUrl: "https://mmg.whatsapp.net/v", directPath: "/v" }) },
);
fs.rmSync(dir, { recursive: true, force: true });
const { videoMessage } = proto.Message.decode(proto.Message.encode(sentClip).finish());
assert.deepEqual([videoMessage.width, videoMessage.height, videoMessage.seconds], [1152, 1920, 30]);
assert.equal(videoMessage.streamingSidecar.length, 40);
assert.equal(videoMessage.caption, "Kandy 😀\nday one");
// A test clip is known again when it comes back from somebody's Status.
assert.match(statusVerdict({ videoMessage }, [testClip("A", sentClip)]), /^Clip A is on your Status exactly/);

console.log("ok: sound sticker fields encode through Baileys", (await import("baileys/package.json", { with: { type: "json" } })).default.version);
