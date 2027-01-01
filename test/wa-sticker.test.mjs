// The WhatsApp half of the sound sticker maker: the WebP and Opus files
// ffmpeg makes, the pack name written into the WebP, the folder of codes the
// site shares with the bot, and the bot's side of that hand-off.
//
// The bot's WhatsApp encoding is checked separately, against the real
// library: cd ops/wabot && node selftest.mjs
//
// Run: node --test test/wa-sticker.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { WEBP_LADDER, WEBP_MAX_BYTES, clipArgs, opusArgs, webpArgs } from "../src/lib/sticker-clip.ts";
import {
  STICKERS_PER_DAY,
  STICKER_CODE_TTL_MS,
  readBotStatus,
  resetBotStatusCache,
  saveStickerCode,
  stickerCodeMessage,
  sweepStickerCodes,
  takeStickerQuota,
  withStickerExif,
} from "../src/lib/sticker-codes.ts";
import {
  SenderLimit,
  claimSticker,
  findCode,
  hidePeople,
  messageText,
  readFields,
  releaseSticker,
  soundStickerContent,
} from "../ops/wabot/lib.mjs";

const ffmpeg = [
  process.env.BIN_DIR,
  path.join(process.cwd(), "bin"),
  path.join(process.cwd(), "..", "social-saver", "bin"),
]
  .filter(Boolean)
  .map((dir) => path.join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"))
  .find((p) => fs.existsSync(p));

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "wa-sticker-test-"));
}

function run(args) {
  const r = spawnSync(ffmpeg, args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}

/** The chunks of a WebP file, by name. */
function webpChunks(buf) {
  assert.equal(buf.toString("ascii", 0, 4), "RIFF");
  assert.equal(buf.readUInt32LE(4), buf.length - 8, "RIFF size");
  assert.equal(buf.toString("ascii", 8, 12), "WEBP");
  const chunks = [];
  let at = 12;
  while (at < buf.length) {
    const size = buf.readUInt32LE(at + 4);
    chunks.push({ id: buf.toString("ascii", at, at + 4), data: buf.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  assert.equal(at, buf.length, "chunks fill the file exactly");
  return chunks;
}

function canvas(vp8x) {
  return [vp8x.readUIntLE(4, 3) + 1, vp8x.readUIntLE(7, 3) + 1];
}

/** The first Ogg page's Opus header: channels and sample rate. */
function opusHead(buf) {
  assert.equal(buf.toString("ascii", 0, 4), "OggS");
  const at = buf.indexOf("OpusHead");
  assert.ok(at > 0, "no OpusHead");
  return { channels: buf[at + 9], rate: buf.readUInt32LE(at + 12) };
}

test("a clip becomes a looping 512 WebP under the size limit, with its sound as mono Opus", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = tempDir();
  try {
    const input = path.join(dir, "tall.mp4");
    run([
      "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
      "-t", "8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", input,
    ]);
    const clip = path.join(dir, "sticker.mp4");
    run(clipArgs(input, clip, { start: 1, length: 6, square: true }));

    const webp = path.join(dir, "sticker.webp");
    run(webpArgs(clip, webp, WEBP_LADDER[0]));
    const buf = fs.readFileSync(webp);
    assert.ok(buf.length <= WEBP_MAX_BYTES, `${buf.length} bytes`);
    const chunks = webpChunks(buf);
    assert.equal(chunks[0].id, "VP8X");
    assert.deepEqual(canvas(chunks[0].data), [512, 512]);
    assert.ok(chunks[0].data[0] & 0x02, "animated flag");
    assert.equal(chunks.find((c) => c.id === "ANIM").data.readUInt16LE(4), 0, "loops forever");
    assert.ok(chunks.filter((c) => c.id === "ANMF").length > 30, "has frames");

    const [first, second] = opusArgs(clip, path.join(dir, "stereo.ogg"), path.join(dir, "sound.ogg"), 6);
    run(first);
    assert.equal(opusHead(fs.readFileSync(path.join(dir, "stereo.ogg"))).channels, 2);
    run(second);
    const sound = fs.readFileSync(path.join(dir, "sound.ogg"));
    assert.deepEqual(opusHead(sound), { channels: 1, rate: 48000 });
    assert.ok(sound.length > 5000 && sound.length < 60_000, `${sound.length} bytes`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a clip that kept its shape sits in the middle of a clear 512 square", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = tempDir();
  try {
    const input = path.join(dir, "wide.mp4");
    run(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", "-t", "3", "-pix_fmt", "yuv420p", "-y", input]);
    const clip = path.join(dir, "clip.mp4");
    run(clipArgs(input, clip, { start: 0, length: 2, square: false }));
    const webp = path.join(dir, "s.webp");
    run(webpArgs(clip, webp, WEBP_LADDER[WEBP_LADDER.length - 1]));
    const chunks = webpChunks(fs.readFileSync(webp));
    assert.deepEqual(canvas(chunks[0].data), [512, 512]);
    assert.ok(chunks[0].data[0] & 0x10, "has transparency for the empty bands");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a silent clip fails the first sound pass, so the sticker goes without sound", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = tempDir();
  try {
    const silent = path.join(dir, "silent.mp4");
    run(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x320:rate=25", "-t", "2", "-pix_fmt", "yuv420p", "-y", silent]);
    const [first] = opusArgs(silent, path.join(dir, "a.ogg"), path.join(dir, "b.ogg"), 2);
    assert.notEqual(spawnSync(ffmpeg, first).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the sound ends a tenth of a second before the picture, never under half a second", () => {
  const [, second] = opusArgs("in", "mid", "out", 6);
  assert.equal(second[second.indexOf("-t") + 1], "5.9");
  const [, short] = opusArgs("in", "mid", "out", 0.4);
  assert.equal(short[short.indexOf("-t") + 1], "0.5");
  // Paths stay separate arguments; nothing is ever run through a shell.
  assert.ok(second.includes("out") && second.includes("mid"));
});

// A minimal animated WebP: VP8X, ANIM and one ANMF, as ffmpeg lays them out.
function fakeWebp(extra = []) {
  const chunk = (id, data) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, "ascii");
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x12;
  vp8x.writeUIntLE(511, 4, 3);
  vp8x.writeUIntLE(511, 7, 3);
  const body = Buffer.concat([chunk("VP8X", vp8x), chunk("ANIM", Buffer.alloc(6)), chunk("ANMF", Buffer.alloc(21)), ...extra]);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "ascii");
  return Buffer.concat([head, body]);
}

test("the pack name goes into the WebP as WhatsApp's EXIF block, once", () => {
  const tagged = withStickerExif(fakeWebp());
  const chunks = webpChunks(tagged);
  assert.deepEqual(chunks.map((c) => c.id), ["VP8X", "ANIM", "ANMF", "EXIF"]);
  assert.ok(chunks[0].data[0] & 0x08, "EXIF flag set");
  assert.ok(chunks[0].data[0] & 0x02, "animation flag kept");
  const exif = chunks[3].data;
  assert.equal(exif.toString("ascii", 0, 4), "II*\0");
  assert.equal(exif.readUInt16LE(10), 0x5741);
  const json = JSON.parse(exif.subarray(22, 22 + exif.readUInt32LE(14)).toString("utf8"));
  assert.equal(json["sticker-pack-name"], "PasteAndSave");
  assert.equal(json["sticker-pack-publisher"], "pasteandsave.com");

  // Tagging again replaces the block instead of adding a second one.
  assert.deepEqual(webpChunks(withStickerExif(tagged)).map((c) => c.id), ["VP8X", "ANIM", "ANMF", "EXIF"]);
});

test("anything that is not an extended WebP is passed through untouched", () => {
  for (const buf of [Buffer.from("not a webp at all, just some text here"), Buffer.alloc(10)]) {
    assert.equal(withStickerExif(buf), buf);
  }
  // A simple (lossy, single frame) WebP has no VP8X chunk to flag.
  const simple = Buffer.concat([Buffer.from("RIFF"), Buffer.from([30, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(22)]);
  assert.equal(withStickerExif(simple), simple);
  // A chunk that claims to run past the end of the file.
  const broken = fakeWebp();
  broken.writeUInt32LE(9999, 12 + 4);
  assert.equal(withStickerExif(broken), broken);
});

test("a saved sticker lands in codes/<code>, whole, and the bot finds it by the message", async () => {
  const dir = tempDir();
  try {
    const now = Date.now();
    const saved = await saveStickerCode({ webp: Buffer.from("webp"), ogg: Buffer.from("ogg") }, dir, now);
    assert.match(saved.code, /^[0-9a-f]{10}$/);
    assert.equal(saved.expiresAt, now + STICKER_CODE_TTL_MS);
    const folder = path.join(dir, "codes", saved.code);
    assert.deepEqual(fs.readdirSync(folder).sort(), ["meta.json", "sound.ogg", "sticker.webp"]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "meta.json"), "utf8")).sound, true);
    // Nothing half written is left beside it.
    assert.deepEqual(fs.readdirSync(path.join(dir, "codes")), [saved.code]);

    // What the visitor sends is what the bot reads back.
    assert.equal(findCode(stickerCodeMessage(saved.code)), saved.code);

    const silent = await saveStickerCode({ webp: Buffer.from("webp"), ogg: null }, dir, now);
    assert.deepEqual(fs.readdirSync(path.join(dir, "codes", silent.code)).sort(), ["meta.json", "sticker.webp"]);
    assert.notEqual(silent.code, saved.code);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("codes that ran out, and folders left half written, are swept", async () => {
  const dir = tempDir();
  try {
    // Saving sweeps too, so the fresh one is saved first, then the old one
    // as of a time when it was still good.
    const fresh = await saveStickerCode({ webp: Buffer.from("b"), ogg: null }, dir);
    const old = await saveStickerCode({ webp: Buffer.from("a"), ogg: null }, dir, Date.now() - 2 * STICKER_CODE_TTL_MS);
    const partial = path.join(dir, "codes", ".abcdefabcd.partial");
    fs.mkdirSync(partial);
    const past = new Date(Date.now() - 5 * 60_000);
    fs.utimesSync(partial, past, past);
    const junk = path.join(dir, "codes", "0123456789");
    fs.mkdirSync(junk); // a code folder with no meta.json

    assert.equal(await sweepStickerCodes(dir), 3);
    assert.deepEqual(fs.readdirSync(path.join(dir, "codes")), [fresh.code]);
    assert.ok(!fs.existsSync(path.join(dir, "codes", old.code)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the site offers codes only while the bot says it is up, recently, with a real invite", () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, "bot-status.json");
    const now = Date.now();
    const check = (status) => {
      fs.writeFileSync(file, JSON.stringify(status));
      resetBotStatusCache();
      return readBotStatus(dir, now);
    };
    const invite = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv";
    assert.deepEqual(check({ ready: true, invite, updatedAt: now - 30_000 }), { invite, number: null, campaign: false, films: 0 });
    assert.equal(check({ ready: true, invite, updatedAt: now - 10 * 60_000 }), null, "stale");
    assert.equal(check({ ready: false, invite, updatedAt: now }), null, "not ready");
    assert.equal(check({ ready: true, invite: "https://evil.example/x", updatedAt: now }), null, "not a group invite");
    assert.equal(check({ ready: true, invite: `${invite}?x=<script>`, updatedAt: now }), null);
    fs.writeFileSync(file, "{not json");
    resetBotStatusCache();
    assert.equal(readBotStatus(dir, now), null);
    resetBotStatusCache();
    assert.equal(readBotStatus(path.join(dir, "missing"), now), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the bot finds a code however it is pasted, and nothing else", () => {
  assert.equal(findCode("PASTEANDSAVE=0123456789"), "0123456789");
  assert.equal(findCode("pasteandsave = ABCDEF0123 please"), "abcdef0123");
  assert.equal(findCode("here it is:\nPASTEANDSAVE=abcdef0123\nthanks"), "abcdef0123");
  for (const text of [
    "",
    "hello",
    "PASTEANDSAVE=0123",
    "PASTEANDSAVE=0123456789abc",
    "PASTEANDSAVE=../../etc/pa",
    "MISTICKER=15cfdd2faf93",
    null,
    undefined,
    "x".repeat(3000) + "PASTEANDSAVE=0123456789",
  ]) {
    assert.equal(findCode(text), null, String(text).slice(0, 40));
  }
});

test("the bot reads typed text, replies and captions through WhatsApp's wrappers", () => {
  assert.equal(messageText({ conversation: "a" }), "a");
  assert.equal(messageText({ extendedTextMessage: { text: "b" } }), "b");
  assert.equal(messageText({ ephemeralMessage: { message: { extendedTextMessage: { text: "c" } } } }), "c");
  assert.equal(messageText({ viewOnceMessageV2: { message: { imageMessage: { caption: "d" } } } }), "d");
  assert.equal(messageText({ stickerMessage: {} }), "");
  assert.equal(messageText(null), "");
});

test("one claim wins when the same code arrives twice at once, and an old code is refused", async () => {
  const dir = tempDir();
  try {
    const saved = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, dir);
    const [a, b] = await Promise.all([claimSticker(dir, saved.code), claimSticker(dir, saved.code)]);
    assert.equal([a, b].filter(Boolean).length, 1);
    assert.equal(await claimSticker(dir, saved.code), null, "used once");

    // A failed send puts it back, so sending the code again works.
    await releaseSticker(dir, a || b, saved.code);
    assert.ok(await claimSticker(dir, saved.code));

    const old = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, dir, Date.now() - 2 * STICKER_CODE_TTL_MS);
    assert.equal(await claimSticker(dir, old.code), null, "ran out");
    assert.equal(await claimSticker(dir, "../codes"), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a sender is slowed down after too many in the window", () => {
  const limit = new SenderLimit(3, 1000);
  assert.deepEqual([1, 2, 3, 4].map(() => limit.take("a", 0)), [true, true, true, false]);
  assert.equal(limit.take("b", 0), true, "others unaffected");
  assert.equal(limit.take("a", 1500), true, "the window moves on");
});

test("a sender is forgotten when the window is over, and asking remembers nobody", async () => {
  const limit = new SenderLimit(3, 40);
  limit.record("a");
  assert.equal(limit.allowed("b"), true);
  assert.deepEqual([...limit.hits.keys()], ["a"]);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(limit.hits.size, 0);
});

test("the log names nobody", () => {
  const line = '{"level":40,"time":1798779600000,"key":{"remoteJid":"94770000001:12@s.whatsapp.net","id":"3EB0123456789"},"to":"200000000000001_1@lid"}';
  assert.equal(hidePeople(line), line.replace("94770000001", "someone").replace("200000000000001", "someone"));
  assert.equal(hidePeople('"participant":"200000000000001@lid","participantUsername":"some.body"'), '"participant":"someone@lid","participantUsername":"someone"');
  const ours = 'using existing group "PasteAndSave Stickers" 120363000000000000@g.us, sent clip 0123456789 (1152x1920)';
  assert.equal(hidePeople(ours), ours);
});

test("the sticker message wraps the sound the way WhatsApp does, and drops the wrapper when silent", () => {
  const withSound = soundStickerContent({ url: "s" }, { url: "a" }, { stanzaId: "1" });
  assert.equal(withSound.audioStickerMessage.message.stickerMessage.audioMessage.url, "a");
  assert.equal(withSound.audioStickerMessage.message.stickerMessage.isAnimated, true);
  assert.equal(withSound.audioStickerMessage.message.stickerMessage.contextInfo.stanzaId, "1");
  const silent = soundStickerContent({ url: "s" }, null, null);
  assert.deepEqual(Object.keys(silent), ["stickerMessage"]);
});

test("the protobuf reader walks nested fields", () => {
  // field 134 (tag 1074 = b2 08), length 4, holding field 1 (tag 0a), length 2, "hi"
  const buf = Buffer.from([0xb2, 0x08, 0x04, 0x0a, 0x02, 0x68, 0x69, 0x68, 0x07]);
  const top = readFields(buf);
  assert.deepEqual(top.map((f) => [f.field, f.wire]), [[134, 2], [13, 0]]);
  assert.equal(Buffer.from(readFields(top[0].value)[0].value).toString(), "hi");
  assert.equal(top[1].value, 7);
  assert.throws(() => readFields(Buffer.from([0x0a, 0x05, 0x01])), /truncated/);
});

test("one visitor gets five WhatsApp stickers a day, kept across restarts, by hashed address", async () => {
  const dir = tempDir();
  try {
    const start = Date.now();
    assert.equal(STICKERS_PER_DAY, 5);
    for (let i = 0; i < 5; i++) {
      const q = await takeStickerQuota("203.0.113.7", dir, start + i * 60_000);
      assert.equal(q.ok, true, `sticker ${i + 1}`);
    }
    const sixth = await takeStickerQuota("203.0.113.7", dir, start + 10 * 60_000);
    assert.equal(sixth.ok, false);
    assert.equal(sixth.retryAt, start + 24 * 60 * 60 * 1000, "when the first of the day runs out");

    // Someone else is not affected.
    assert.equal((await takeStickerQuota("198.51.100.2", dir, start)).ok, true);

    // A day after the first, one more is allowed.
    assert.equal((await takeStickerQuota("203.0.113.7", dir, start + 24 * 60 * 60 * 1000 + 1)).ok, true);

    // The address itself is never written down.
    const saved = fs.readFileSync(path.join(dir, "daily.json"), "utf8");
    assert.ok(!saved.includes("203.0.113.7") && !saved.includes("198.51.100.2"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a sticker that never got a code is given back", async () => {
  const dir = tempDir();
  try {
    const now = Date.now();
    const taken = [];
    for (let i = 0; i < 5; i++) taken.push(await takeStickerQuota("x", dir, now + i));
    assert.equal((await takeStickerQuota("x", dir, now + 10)).ok, false);
    await taken[2].release();
    assert.equal((await takeStickerQuota("x", dir, now + 20)).ok, true);
    assert.equal((await takeStickerQuota("x", dir, now + 30)).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("five jobs finishing at once cannot squeeze a sixth through", async () => {
  const dir = tempDir();
  try {
    const now = Date.now();
    const results = await Promise.all(Array.from({ length: 8 }, () => takeStickerQuota("same", dir, now)));
    assert.equal(results.filter((r) => r.ok).length, 5);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the bot counts a person's stickers only when one is sent", () => {
  const daily = new SenderLimit(5, 24 * 60 * 60 * 1000);
  for (let i = 0; i < 5; i++) {
    assert.equal(daily.allowed("p", i), true);
    daily.record("p", i);
  }
  assert.equal(daily.allowed("p", 10), false);
  // Asking does not use one up.
  const fresh = new SenderLimit(1, 1000);
  assert.equal(fresh.allowed("q", 0), true);
  assert.equal(fresh.allowed("q", 0), true);
});
