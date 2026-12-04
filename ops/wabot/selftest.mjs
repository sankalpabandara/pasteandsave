// Checks, against the installed Baileys, that a sticker with sound survives
// every step the bot puts it through before it goes on the wire: building
// the message, then encoding it. Run after installing or updating:
//
//   node selftest.mjs

import assert from "node:assert/strict";
import { generateWAMessageFromContent, proto } from "baileys";
import { addSoundStickerFields, checkSoundStickerEncoding, readFields, soundStickerContent } from "./lib.mjs";

addSoundStickerFields(proto);
addSoundStickerFields(proto); // a second call changes nothing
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

console.log("ok: sound sticker fields encode through Baileys", (await import("baileys/package.json", { with: { type: "json" } })).default.version);
