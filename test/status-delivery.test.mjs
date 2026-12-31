// Status clips sent on WhatsApp: what the site lets through, the code store,
// and the bot itself run against a stand in for WhatsApp.
//
// Run: node --test test/status-delivery.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkClip } from "../src/lib/clip-check.ts";
import { STATUS_CLIP_RULES } from "../src/lib/status-clip.ts";
import {
  CLIPS_PER_DAY,
  STICKERS_PER_DAY,
  readBotStatus,
  resetBotStatusCache,
  saveClipCode,
  saveStickerCode,
  stickerCodeMessage,
  takeClipQuota,
  takeStickerQuota,
} from "../src/lib/sticker-codes.ts";
import * as guide from "../src/content/status-video-guide.ts";
import { clipContent, codeKind, numberOf } from "../ops/wabot/lib.mjs";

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

test("only clips this site makes are let through", () => {
  assert.deepEqual(checkClip(mp4(), STATUS_CLIP_RULES), { width: 1152, height: 1920, seconds: 30 });
  assert.deepEqual(checkClip(mp4({ width: 720, height: 1280, seconds: 60 }), STATUS_CLIP_RULES), { width: 720, height: 1280, seconds: 60 });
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
    heavy: Buffer.concat([mp4(), box("free", Buffer.alloc(16_000_000))]),
  })) {
    assert.equal(checkClip(file, STATUS_CLIP_RULES), null, why);
  }
});

test("a clip waits under a code of its own kind, and few enough may wait", async () => {
  const dir = temp();
  const info = { width: 1152, height: 1920, seconds: 29.8 };
  const { code } = await saveClipCode(mp4(), info, dir);
  assert.equal(await codeKind(dir, code), "clip");
  const sticker = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, dir);
  assert.equal(await codeKind(dir, sticker.code), "sticker");
  assert.equal(await codeKind(dir, "0000000000"), null);
  assert.equal(await codeKind(dir, "../../etc"), null);
  // 198 more, copied rather than saved one by one: every save sweeps them all.
  for (let i = 1; i < 199; i++) {
    fs.cpSync(path.join(dir, "codes", code), path.join(dir, "codes", String(i).padStart(10, "0")), { recursive: true });
  }
  assert.ok(await saveClipCode(Buffer.from("x"), info, dir), "the 200th fits");
  assert.equal(await saveClipCode(Buffer.from("x"), info, dir), null);
  assert.ok(await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, dir), "stickers still go through");
});

test("clips and stickers are counted apart", async () => {
  const dir = temp();
  for (let i = 0; i < CLIPS_PER_DAY; i++) assert.ok((await takeClipQuota("1.2.3.4", dir)).ok);
  assert.equal((await takeClipQuota("1.2.3.4", dir)).ok, false);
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

test("the message states size and length and has no caption", () => {
  const c = clipContent("a.mp4", { width: 1152, height: 1920, seconds: 29.8 }, "abc");
  assert.deepEqual(c, { video: { url: "a.mp4" }, mimetype: "video/mp4", width: 1152, height: 1920, seconds: 30, jpegThumbnail: "abc" });
});

test("proxy.ts leaves the clip upload alone", () => {
  assert.match(fs.readFileSync("src/proxy.ts", "utf8"), /favicon\.ico\|api\/sticker\/upload\|api\/sticker\/clip\|/);
});

// ---- the whole bot, with WhatsApp replaced ---------------------------------

const FAKE_BAILEYS = `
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
let failing = false;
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
      if (c.video && failing) throw new Error("upload failed");
      out(c.video ? { chat, clip: fs.readFileSync(c.video.url, "latin1"), width: c.width, height: c.height, seconds: c.seconds } : { chat, text: c.text });
      return { key: { id: "v" }, message: {} };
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

  const info = { width: 1152, height: 1920, seconds: 29.8 };
  const { code } = await saveClipCode(mp4(), info, store);
  say("1@g.us", code);
  assert.match((await next()).text, /private chat/);
  assert.equal(await codeKind(store, code), "clip", "the code still works");

  bot.send({ failing: true });
  say("888@lid", code);
  assert.match((await next()).text, /same code again/);
  bot.send({ failing: false });
  say("888@lid", code);
  assert.deepEqual(await next(), { chat: "888@lid", clip: mp4().toString("latin1"), width: 1152, height: 1920, seconds: 30 });
  assert.match((await next()).text, /My status/);
  assert.equal(fs.existsSync(path.join(store, "codes", code)), false);

  say("888@lid", code);
  await next(); // the cross on the used code
  assert.match((await next()).text, /already used/);

  const second = await saveClipCode(mp4(), info, store);
  const sticker = await saveStickerCode({ webp: Buffer.from("w"), ogg: null }, store);
  say("888@lid", second.code);
  say("1@g.us", sticker.code);
  assert.ok((await next()).clip, "a second clip comes without the steps again");
  assert.deepEqual(await next(), { chat: "1@g.us", sticker: true });
  assert.deepEqual(fs.readdirSync(path.join(store, "claimed")), []);
});
