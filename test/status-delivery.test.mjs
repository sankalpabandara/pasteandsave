// Status clips sent on WhatsApp: what the site lets through, the code store,
// and the bot itself run against a stand in for WhatsApp.
//
// Run: node --test test/status-delivery.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { checkClip } from "../src/lib/clip-check.ts";
import { STATUS_CLIP_RULES, STATUS_MAX_BYTES } from "../src/lib/status-clip.ts";
import {
  CLIPS_PER_DAY,
  STICKERS_PER_DAY,
  STICKER_CODE_TTL_MS,
  clipUploadFolder,
  findClipCode,
  readBotStatus,
  resetBotStatusCache,
  saveClipCode,
  saveStickerCode,
  startClipUpload,
  stickerCodeMessage,
  storeClipPiece,
  sweepStickerCodes,
  takeClipQuota,
  takeStickerQuota,
} from "../src/lib/sticker-codes.ts";
import * as guide from "../src/content/status-video-guide.ts";
import { clipContent, clipsIn, codeKind, numberOf, statusVerdict, testClip } from "../ops/wabot/lib.mjs";

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "status-delivery-"));

const box = (type, ...body) => {
  const b = Buffer.concat(body);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(b.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, b]);
};
const u32 = (...n) => Buffer.concat(n.map((x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b; }));

function mp4({ width = 1152, height = 1920, seconds = 30, codec = "avc1", tracks = 1 } = {}) {
  const entry = Buffer.alloc(78);
  entry.writeUInt16BE(width, 24);
  entry.writeUInt16BE(height, 26);
  const trak = (e) => box("trak", box("mdia", box("minf", box("stbl", box("stsd", u32(0, 1), e)))));
  const pictures = Array.from({ length: tracks }, () => trak(box(codec, entry)));
  const mvhd = box("mvhd", u32(0, 0, 0, 1000, seconds * 1000), Buffer.alloc(80));
  return Buffer.concat([
    box("ftyp", Buffer.from("isom"), u32(512)),
    box("moov", mvhd, ...pictures, trak(box("mp4a", Buffer.alloc(28)))),
    box("mdat", Buffer.from("PICTURE")),
  ]);
}

const check = async (data, rules = STATUS_CLIP_RULES) => {
  const file = path.join(temp(), "clip.mp4");
  fs.writeFileSync(file, data);
  return checkClip(file, rules);
};

/** Puts a video's parts where the site collects them, and files them under one code. */
let uploads = 0;
async function saveVideo(dir, parts, caption = "") {
  const id = (++uploads).toString(16).padStart(32, "0");
  const folder = clipUploadFolder(id, parts.length, dir);
  assert.equal(await startClipUpload(folder), true);
  assert.equal(await startClipUpload(folder), false, "the same part sent again does not start over");
  const clips = [];
  for (const [i, data] of parts.entries()) {
    fs.writeFileSync(path.join(folder, `${i + 1}.mp4`), data);
    clips.push(await checkClip(path.join(folder, `${i + 1}.mp4`), STATUS_CLIP_RULES));
  }
  const saved = await saveClipCode(id, { caption, clips }, dir);
  assert.deepEqual(await findClipCode(id, dir), saved, "asking twice gives the same code");
  return saved;
}

test("only clips this site makes are let through", async () => {
  assert.deepEqual(await check(mp4()), { width: 1152, height: 1920, seconds: 30 });
  assert.deepEqual(await check(mp4({ width: 720, height: 1280, seconds: 62 })), { width: 720, height: 1280, seconds: 62 });
  assert.deepEqual(await check(mp4({ width: 1080 })), { width: 1080, height: 1920, seconds: 30 });
  assert.equal(await checkClip(path.join(temp(), "missing.mp4"), STATUS_CLIP_RULES), null);
  // The index after the pictures, and a picture box that states its size the long way.
  const [ftyp, moov, mdat] = [mp4().subarray(0, 16), mp4().subarray(16, -15), mp4().subarray(-15)];
  const long = Buffer.concat([u32(1), Buffer.from("mdat"), u32(0, 23), Buffer.from("PICTURE")]);
  assert.ok(await check(Buffer.concat([ftyp, mdat, moov])));
  assert.ok(await check(Buffer.concat([ftyp, long, moov])));
  assert.equal(await check(Buffer.concat([ftyp, moov, moov, mdat])), null, "two indexes");
  assert.equal(await check(mp4(), { ...STATUS_CLIP_RULES, maxBytes: 100 }), null, "too heavy");
  for (const [why, file] of Object.entries({
    size: mp4({ width: 1920, height: 1080 }),
    long: mp4({ seconds: 90 }),
    empty: mp4({ seconds: 0 }),
    codec: mp4({ codec: "hvc1" }),
    "no picture": mp4({ tracks: 0 }),
    "two pictures": mp4({ tracks: 2 }),
    "cut off": mp4().subarray(0, 200),
    nothing: Buffer.alloc(0),
    text: Buffer.from("<html>not a video at all</html>"),
    zeros: Buffer.alloc(4096),
  })) {
    assert.equal(await check(file), null, why);
  }
});

test("all parts of a video wait under one code, which is not a sticker's", async () => {
  const dir = temp();
  const { code } = await saveVideo(dir, [mp4(), mp4({ seconds: 12 })], "Kandy 😀");
  assert.match(code, /^[0-9a-f]{10}$/);
  assert.equal(await codeKind(dir, code), "clip");
  const clips = await clipsIn(path.join(dir, "codes", code));
  assert.deepEqual(clips.map((c) => [path.basename(c.file), c.seconds, c.caption]), [["1.mp4", 30, "Kandy 😀"], ["2.mp4", 12, ""]]);
  const sticker = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, dir);
  assert.equal(await codeKind(dir, sticker.code), "sticker");
  assert.equal(await codeKind(dir, "0000000000"), null);
  assert.equal(await codeKind(dir, "../../etc"), null);
  for (const id of ["", "../../../../etc/passwd", "F".repeat(32), "a".repeat(31)]) assert.equal(clipUploadFolder(id, 2, dir), null);
  assert.equal(await findClipCode("f".repeat(32), dir), null);
});

test("a part's pieces may come in any order, together, and twice", async () => {
  const dir = temp();
  const folder = clipUploadFolder("b".repeat(32), 2, dir);
  const whole = mp4({ seconds: 12 });
  const store = (part, from, to, most = STATUS_MAX_BYTES) =>
    storeClipPiece(folder, part, from, Readable.from([whole.subarray(from, from + 5), whole.subarray(from + 5, to)]), most);
  const on = (part) => fs.readFileSync(path.join(folder, `${part}.mp4`));
  assert.equal(await store(1, 0, 100), false, "nothing is kept before there is room for it");
  await startClipUpload(folder);
  const cuts = [0, 100, 200, whole.length];
  const answers = await Promise.all([2, 0, 1, 0].map((i) => store(1, cuts[i], cuts[i + 1])));
  assert.deepEqual(answers, [true, true, true, true]);
  assert.deepEqual(on(1), whole);
  await store(2, 0, whole.length);
  await store(2, 100, 200);
  assert.deepEqual(on(2), whole, "a piece sent again leaves the rest alone");
  await assert.rejects(store(1, 100, whole.length, 150), RangeError);
  assert.deepEqual(await checkClip(path.join(folder, "2.mp4"), STATUS_CLIP_RULES), { width: 1152, height: 1920, seconds: 12 });
});

test("a video that never arrived in full is deleted after an hour", async () => {
  const dir = temp();
  const folder = clipUploadFolder("a".repeat(32), 3, dir);
  await startClipUpload(folder);
  fs.writeFileSync(path.join(folder, "1.mp4"), mp4());
  assert.equal(await sweepStickerCodes(dir, Date.now() + STICKER_CODE_TTL_MS - 60_000), 0);
  assert.equal(await sweepStickerCodes(dir, Date.now() + STICKER_CODE_TTL_MS + 60_000), 1);
  assert.equal(fs.existsSync(folder), false);
});

test("clips and stickers are counted apart, and a video's parts all at once or not at all", async () => {
  const dir = temp();
  for (let i = 0; i < 9; i++) assert.ok((await takeClipQuota("1.2.3.4", 10, dir)).ok);
  const last = await takeClipQuota("1.2.3.4", 10, dir);
  assert.ok(last.ok);
  assert.equal((await takeClipQuota("1.2.3.4", 1, dir)).ok, false);
  await last.release();
  assert.equal((await takeClipQuota("1.2.3.4", 11, dir)).ok, false);
  assert.ok((await takeClipQuota("1.2.3.4", 10, dir)).ok);
  assert.ok((await takeStickerQuota("1.2.3.4", dir)).ok);
  assert.ok(JSON.stringify(guide.STATUS_VIDEO_FAQS).includes(`"${CLIPS_PER_DAY} a day.`));
  const bot = fs.readFileSync("ops/wabot/index.mjs", "utf8");
  assert.ok(bot.includes(`const CLIPS_PER_DAY = ${CLIPS_PER_DAY};`));
  assert.ok(bot.includes(`const STICKERS_PER_DAY = ${STICKERS_PER_DAY};`));
});

test("the bot's number is read from its own id, and the site trusts only a number", () => {
  assert.equal(numberOf("15550001111:3@s.whatsapp.net"), "15550001111");
  assert.equal(numberOf("15550001111@s.whatsapp.net"), "15550001111");
  for (const id of ["123456789012345@lid", "", undefined, "abc@s.whatsapp.net"]) assert.equal(numberOf(id), null);
  const dir = temp();
  const status = (number) => {
    const invite = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOp";
    fs.writeFileSync(path.join(dir, "bot-status.json"), JSON.stringify({ ready: true, invite, number, updatedAt: Date.now() }));
    resetBotStatusCache();
    return readBotStatus(dir).number;
  };
  assert.equal(status("15550001111"), "15550001111");
  assert.equal(status("1/evil?x="), null);
  assert.equal(status(undefined), null);
});

test("the message states size and length, and has a caption only when there is one", () => {
  const clip = { file: "a.mp4", width: 1152, height: 1920, seconds: 29.8, caption: "" };
  const plain = { video: { url: "a.mp4" }, mimetype: "video/mp4", width: 1152, height: 1920, seconds: 30, jpegThumbnail: "abc" };
  assert.deepEqual(clipContent(clip, "abc"), plain);
  assert.deepEqual(clipContent({ ...clip, caption: "Hi" }, "abc"), { ...plain, caption: "Hi" });
});

test("a test clip on a Status is told apart from one WhatsApp made again", () => {
  const video = (print, seconds, bytes, width, height) => ({ videoMessage: { fileSha256: Buffer.from(print), seconds, fileLength: bytes, width, height } });
  const clips = [testClip("A", video("one", 10, 7_600_000)), testClip("B", video("two", 13, 9_900_000))];
  assert.equal(statusVerdict(video("two", 13, 9_900_000, 1152, 1920), clips), "Clip B is on your Status exactly as we sent it.");
  assert.equal(
    statusVerdict({ ephemeralMessage: { message: video("new", 12, 1_940_000, 720, 1280) } }, clips),
    "WhatsApp compressed clip B again: 720 by 1280, 1.9 MB instead of 9.9 MB.",
  );
  assert.equal(statusVerdict(video("other", 33, 5_000_000, 720, 1280), clips), null, "another video of theirs");
  assert.equal(statusVerdict({ imageMessage: {} }, clips), null);
});

test("nginx lets through what the page may send", () => {
  const limit = Number(/client_max_body_size (\d+)m;/.exec(fs.readFileSync("ops/wabot/README.md", "utf8"))[1]);
  assert.ok(limit * 1024 * 1024 > STATUS_CLIP_RULES.maxBytes);
});

test("proxy.ts leaves the clip upload alone", () => {
  assert.match(fs.readFileSync("src/proxy.ts", "utf8"), /favicon\.ico\|api\/sticker\/upload\|api\/sticker\/clip\|/);
});

// ---- the whole bot, with WhatsApp replaced ---------------------------------

const FAKE_BAILEYS = `
import { createHash } from "node:crypto";
import fs from "node:fs";
const out = (x) => process.send(x);
const enc = { encode: (m, w) => w };
export const proto = { Message: { encode: () => ({}), StickerMessage: enc, AudioMessage: enc, FutureProofMessage: enc } };
export const Browsers = { ubuntu: () => [] };
export const DisconnectReason = { restartRequired: 515, loggedOut: 401 };
export const fetchLatestBaileysVersion = async () => ({ version: [1] });
export const useMultiFileAuthState = async () => ({ state: { creds: { registered: true } }, saveCreds() {} });
export const prepareWAMessageMedia = async (m) => (m.sticker ? { stickerMessage: {} } : { audioMessage: {} });
export const generateWAMessageFromContent = (_c, message) => ({ key: { id: "s" }, message });
let failing = null;
export default function make() {
  const on = {};
  process.on("message", (m) => { if ("failing" in m) failing = m.failing; else on["messages.upsert"]({ type: "notify", messages: [m] }); });
  setTimeout(() => on["connection.update"]({ connection: "open" }), 20);
  return {
    user: { id: "15550001111:3@s.whatsapp.net" }, authState: { creds: { registered: true } },
    ev: { on: (n, f) => { on[n] = f; } },
    groupMetadata: async () => ({ participants: [] }), groupInviteCode: async () => "AbCdEfGhIjKlMnOp",
    relayMessage: async (chat) => out({ chat, sticker: true }),
    sendMessage: async (chat, c) => {
      if (c.video && failing && fs.readFileSync(c.video.url, "latin1").endsWith(failing)) throw new Error("upload failed");
      out(c.video ? { chat, clip: fs.readFileSync(c.video.url, "latin1"), width: c.width, height: c.height, seconds: c.seconds, ...(c.caption && { caption: c.caption }) } : { chat, text: c.text });
      if (!c.video) return { key: { id: "v" }, message: {} };
      const file = fs.readFileSync(c.video.url);
      const fileSha256 = createHash("sha256").update(file).digest();
      return { key: { id: "v" }, message: { videoMessage: { seconds: c.seconds, fileLength: file.length, fileSha256 } } };
    },
  };
}`;

test("the bot sends clips privately, never to the group, and stickers as before", { timeout: 60_000 }, async (t) => {
  const dir = temp();
  const pkg = (name, code) => {
    const at = path.join(dir, "node_modules", name);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, "package.json"), JSON.stringify({ name, type: "module", main: "index.js" }));
    fs.writeFileSync(path.join(at, "index.js"), code);
  };
  pkg("baileys", FAKE_BAILEYS);
  pkg("pino", "export default () => ({});");
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  // The sound field check needs the real library; selftest.mjs covers it.
  fs.writeFileSync(
    path.join(dir, "lib.mjs"),
    fs.readFileSync("ops/wabot/lib.mjs", "utf8").replace("export function checkSoundStickerEncoding(proto) {", "$& return true;"),
  );
  fs.copyFileSync("ops/wabot/index.mjs", path.join(dir, "index.mjs"));
  const store = path.join(dir, "store");
  const state = path.join(dir, "state.json");
  fs.writeFileSync(state, JSON.stringify({ groups: ["1@g.us"], current: "1@g.us" }));

  const bot = spawn(process.execPath, [path.join(dir, "index.mjs")], {
    env: { ...process.env, STICKER_STORE_DIR: store, WABOT_AUTH_DIR: path.join(dir, "auth"), WABOT_STATE_FILE: state },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    serialization: "advanced",
  });
  t.after(() => bot.kill());
  const inbox = [];
  bot.on("message", (m) => inbox.push(m));
  const next = async () => {
    for (let i = 0; i < 400 && !inbox.length; i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(inbox.length, "the bot said nothing");
    return inbox.shift();
  };
  let id = 0;
  const say = (chat, code) =>
    bot.send({
      key: { remoteJid: chat, participant: chat.endsWith("@g.us") ? "777@lid" : undefined, id: String(++id) },
      messageTimestamp: Math.floor(Date.now() / 1000),
      message: { conversation: stickerCodeMessage(code) },
    });

  const statusFile = path.join(store, "bot-status.json");
  for (let i = 0; i < 400; i++) {
    if (fs.existsSync(statusFile) && fs.readFileSync(statusFile, "utf8").includes('"ready": true')) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  resetBotStatusCache();
  assert.equal(readBotStatus(store).number, "15550001111");

  // Three parts that can be told apart by their last letter.
  const part = (letter, seconds) => Buffer.concat([mp4({ seconds }), box("free", Buffer.from(letter))]);
  const arrives = (letter, seconds, caption) =>
    ({ chat: "888@lid", clip: part(letter, seconds).toString("latin1"), width: 1152, height: 1920, seconds, ...(caption && { caption }) });

  const { code } = await saveVideo(store, [part("A", 30), part("B", 30), part("C", 9)], "Kandy 😀");
  say("1@g.us", code);
  assert.match((await next()).text, /private chat/);
  assert.equal(await codeKind(store, code), "clip", "the code still works");

  // The second part fails. The same code then goes on from there, without doubles.
  bot.send({ failing: "B" });
  say("888@lid", code);
  assert.deepEqual(await next(), arrives("A", 30, "Kandy 😀"));
  assert.match((await next()).text, /same code again/);
  bot.send({ failing: null });
  say("888@lid", code);
  assert.deepEqual(await next(), arrives("B", 30));
  assert.deepEqual(await next(), arrives("C", 9));
  assert.equal(fs.existsSync(path.join(store, "codes", code)), false);

  say("888@lid", code);
  await next(); // the cross on the used code
  assert.match((await next()).text, /already used/);

  // A code from before parts shared one still works, and a new person gets the steps.
  const old = path.join(store, "codes", "00000000aa");
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, "clip.mp4"), mp4());
  fs.writeFileSync(path.join(old, "meta.json"), JSON.stringify({ expiresAt: Date.now() + 60_000, kind: "clip", width: 1152, height: 1920, seconds: 29.8 }));
  say("999@lid", "00000000aa");
  assert.deepEqual(await next(), { chat: "999@lid", clip: mp4().toString("latin1"), width: 1152, height: 1920, seconds: 30 });
  assert.match((await next()).text, /My status/);

  const second = await saveVideo(store, [mp4()]);
  const sticker = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, store);
  say("999@lid", second.code);
  say("1@g.us", sticker.code);
  assert.ok((await next()).clip, "a second clip comes without the steps again");
  assert.deepEqual(await next(), { chat: "1@g.us", sticker: true });
  // The bot tidies up a moment after it has sent.
  const claimed = () => fs.readdirSync(path.join(store, "claimed"));
  for (let i = 0; i < 200 && claimed().length; i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(claimed(), []);

  // Our own test code: the bot says what became of its clips on that person's Status, and only theirs.
  const tests = path.join(store, "codes", "00000000bb");
  fs.mkdirSync(tests);
  const clips = [10, 13].map((seconds) => ({ width: 1152, height: 1920, seconds }));
  clips.forEach((c, i) => fs.writeFileSync(path.join(tests, `${i + 1}.mp4`), mp4(c)));
  fs.writeFileSync(path.join(tests, "meta.json"), JSON.stringify({ expiresAt: Date.now() + 60_000, kind: "clip", check: true, clips }));
  const post = (participant, seconds, file) =>
    bot.send({
      key: { remoteJid: "status@broadcast", participant, id: String(++id) },
      message: { videoMessage: { width: 720, height: 1280, seconds, fileLength: file.length, fileSha256: createHash("sha256").update(file).digest() } },
    });
  say("999@lid", "00000000bb");
  assert.equal((await next()).seconds, 10);
  assert.equal((await next()).seconds, 13);
  post("555@lid", 10, mp4(clips[0]));
  post("999:4@lid", 10, mp4(clips[0]));
  assert.deepEqual(await next(), { chat: "999@lid", text: "Clip A is on your Status exactly as we sent it." });
  post("999@lid", 40, Buffer.from("their own video"));
  post("999@lid", 13, Buffer.from("made again"));
  assert.match((await next()).text, /^WhatsApp compressed clip B again: 720 by 1280/);
});
