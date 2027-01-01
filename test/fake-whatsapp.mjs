// The WhatsApp bot (ops/wabot) as a process of its own, for the tests. WhatsApp
// is replaced: what the bot sends comes back here, and nothing leaves this
// computer.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Takes messages for the bot, and orders for WhatsApp itself: { failing: "B" }
// makes uploads of files that end in B fail, { refusing: "463" } makes its server
// refuse films, { silent: true } keeps it from answering at all.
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
let ids = 0;
export const generateMessageIDV2 = () => "3EB0" + String(++ids).padStart(18, "0");
const mode = { failing: null, refusing: null, silent: false };
export default function make({ logger }) {
  const on = {};
  process.on("message", (m) => {
    if (!m.key) return Object.assign(mode, m);
    // The real one names the sender like this when a message cannot be read.
    logger.warn({ key: m.key });
    on["messages.upsert"]({ type: "notify", messages: [m] });
  });
  setTimeout(() => on["connection.update"]({ connection: "open" }), 20);
  const answer = (id) => {
    if (mode.silent) return;
    on["CB:ack,class:message"]({ attrs: { id, ...(mode.refusing && { error: mode.refusing }) } });
    if (!mode.refusing) setTimeout(() => on["messages.update"]([{ key: { id, fromMe: true }, update: { status: 3 } }]), 20);
  };
  return {
    user: { id: "15550001111:3@s.whatsapp.net" }, authState: { creds: { registered: true } },
    ws: { on: (n, f) => { on[n] = f; } },
    ev: { on: (n, f) => { on[n] = f; } },
    groupMetadata: async () => ({ participants: [] }), groupInviteCode: async () => "AbCdEfGhIjKlMnOp",
    relayMessage: async (chat) => out({ chat, sticker: true }),
    sendMessage: async (chat, c, { messageId: id = "v" } = {}) => {
      if (c.video && mode.failing && fs.readFileSync(c.video.url, "latin1").endsWith(mode.failing)) throw new Error("upload failed");
      out(c.video ? { chat, clip: fs.readFileSync(c.video.url, "latin1"), width: c.width, height: c.height, seconds: c.seconds, ...(c.caption && { caption: c.caption }) } : { chat, text: c.text });
      setTimeout(answer, 20, id);
      if (!c.video) return { key: { id }, message: {} };
      const file = fs.readFileSync(c.video.url);
      const fileSha256 = createHash("sha256").update(file).digest();
      return { key: { id }, message: { videoMessage: { seconds: c.seconds, fileLength: file.length, fileSha256 } } };
    },
  };
}`;

/** Starts the bot with its files in dir, and waits until it says it is up. */
export async function startBot(t, dir) {
  const pkg = (name, code) => {
    const at = path.join(dir, "node_modules", name);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, "package.json"), JSON.stringify({ name, type: "module", main: "index.js" }));
    fs.writeFileSync(path.join(at, "index.js"), code);
  };
  pkg("baileys", FAKE_BAILEYS);
  pkg("pino", "export default ({ hooks }) => ({ warn: (about) => console.log(hooks.streamWrite(JSON.stringify(about))) });");
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const file of ["index.mjs", "campaign.mjs"]) fs.copyFileSync(`ops/wabot/${file}`, path.join(dir, file));
  // The sound field check needs the real library; selftest.mjs covers it.
  fs.writeFileSync(
    path.join(dir, "lib.mjs"),
    fs.readFileSync("ops/wabot/lib.mjs", "utf8").replace("export function checkSoundStickerEncoding(proto) {", "$& return true;"),
  );
  const store = path.join(dir, "store");
  const state = path.join(dir, "state.json");
  fs.writeFileSync(state, JSON.stringify({ groups: ["1@g.us"], current: "1@g.us" }));

  const bot = spawn(process.execPath, [path.join(dir, "index.mjs")], {
    env: { ...process.env, STICKER_STORE_DIR: store, WABOT_AUTH_DIR: path.join(dir, "auth"), WABOT_STATE_FILE: state },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
    serialization: "advanced",
  });
  t.after(() => bot.kill());
  let log = "";
  bot.stdout.on("data", (text) => (log += text));
  const inbox = [];
  bot.on("message", (m) => inbox.push(m));

  const until = async (what, why) => {
    for (let i = 0; i < 400; i++) {
      const value = await what();
      if (value) return value;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.fail(why);
  };
  const statusFile = path.join(store, "bot-status.json");
  await until(() => fs.existsSync(statusFile) && fs.readFileSync(statusFile, "utf8").includes('"ready": true'), "the bot did not start");

  let ids = 0;
  const newId = () => String(++ids);
  return {
    bot,
    store,
    until,
    newId,
    log: () => log,
    /** What the bot sent next. */
    next: () => until(() => inbox.shift(), "the bot said nothing"),
    say: (chat, conversation) =>
      bot.send({
        key: { remoteJid: chat, participant: chat.endsWith("@g.us") ? "777@lid" : undefined, id: newId() },
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: { conversation },
      }),
  };
}
