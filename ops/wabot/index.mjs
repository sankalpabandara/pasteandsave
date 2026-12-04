// PasteAndSave's WhatsApp sticker bot.
//
// The site makes a sticker with sound and files it under a code (see
// src/lib/sticker-codes.ts). A visitor sends the code in our WhatsApp group;
// this bot, linked to a spare WhatsApp number as one of its devices, sees the
// code, uploads the sticker's two files and answers with the sticker, sound
// included. It also tells the site, every minute, that it is up and what the
// group's invite link is; the site only hands out codes while it is.
//
// Runs on the server as its own pm2 process, from a copy of this folder at
// /opt/wabot. See README.md for linking a number and updating.

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import pino from "pino";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  proto,
  // Not a React hook, whatever the name says; renamed so the site's lint
  // rules do not read it as one.
  useMultiFileAuthState as loadAuthState,
} from "baileys";
import {
  SenderLimit,
  addSoundStickerFields,
  checkSoundStickerEncoding,
  claimSticker,
  findCode,
  messageText,
  releaseSticker,
  soundStickerContent,
} from "./lib.mjs";

const STORE = process.env.STICKER_STORE_DIR || "/var/lib/pasteandsave/stickers";
const AUTH_DIR = process.env.WABOT_AUTH_DIR || "/var/lib/pasteandsave/wabot-auth";
const STATE_FILE = process.env.WABOT_STATE_FILE || "/var/lib/pasteandsave/wabot-state.json";
// Only needed to link the first time: the spare number, country code first,
// digits only. Once linked the session in AUTH_DIR is used instead.
const BOT_NUMBER = (process.env.BOT_NUMBER || "").replace(/\D/g, "");
const GROUP_NAME = process.env.GROUP_NAME || "PasteAndSave Stickers";
// Codes sent straight to the bot's number are answered too, unless this is 0.
const ANSWER_DIRECT = process.env.ANSWER_DIRECT !== "0";
const PAGE = "pasteandsave.com/whatsapp-audio-sticker-maker";

// WhatsApp groups hold 1024 people. A new group is started a little before.
const GROUP_FULL_AT = 1000;
// Messages older than this when they arrive (sent while the bot was down)
// are skipped: their codes have run out anyway.
const STALE_MESSAGE_S = 60 * 60;
// Any code message counts here, used or not, so nobody can make the bot
// reply over and over; past it their messages are ignored for a while.
const BURST = new SenderLimit(8, 10 * 60 * 1000);
// Stickers actually sent to one person in a day. The site also allows five
// codes per visitor a day; this catches codes passed around or made from
// many addresses. Every sticker is a message from our number, and a number
// that sends too much is banned.
const STICKERS_PER_DAY = 5;
const DAILY = new SenderLimit(STICKERS_PER_DAY, 24 * 60 * 60 * 1000);
// Never more waiting than this; past it new requests are refused.
const MAX_QUEUE = 300;
// A pause between sends, so the number does not look like it is flooding.
const SEND_GAP_MS = 1200;
// A pairing code is asked for at most this many times per start.
const MAX_PAIRING_TRIES = 6;

const GROUP_DESCRIPTION =
  `Make a sticker with sound at ${PAGE}, then send the code it gives you here. ` +
  "This bot answers with your sticker within a few seconds. Messages without a code are not answered.";

const logger = pino({ level: process.env.WABOT_LOG_LEVEL || "warn" });

function log(...parts) {
  console.log(new Date().toISOString(), ...parts);
}

async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(value, null, 2));
  await fsp.rename(temp, file);
}

function readState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return { groups: Array.isArray(state.groups) ? state.groups : [], current: state.current || null };
  } catch {
    return { groups: [], current: null };
  }
}

// ---- what the site reads ---------------------------------------------------

let status = { ready: false, invite: null, reason: "starting" };

async function publishStatus() {
  try {
    await writeJsonAtomic(path.join(STORE, "bot-status.json"), { ...status, updatedAt: Date.now() });
  } catch (err) {
    log("could not write the status file:", err?.message || err);
  }
}

function setStatus(next) {
  status = { ...status, ...next };
  void publishStatus();
}

// ---- the protocol fields ---------------------------------------------------

addSoundStickerFields(proto);
try {
  checkSoundStickerEncoding(proto);
} catch (err) {
  // Without the fields every sticker would arrive silent, or not at all.
  // Better to stay down, so the site keeps offering the MP4 instead.
  log("sound sticker encoding check failed, not connecting:", err?.message || err);
  setStatus({ ready: false, reason: "encoding check failed" });
  setInterval(publishStatus, 60_000);
  await new Promise(() => {});
}

// ---- the connection --------------------------------------------------------

let sock = null;
let state = readState();
let pairingTries = 0;
let reconnectDelay = 2000;
const groupCache = new Map();
// Recently sent messages, for when a phone fails to decrypt one and asks for
// it again.
const sent = new Map();

async function connect() {
  const { state: auth, saveCreds } = await loadAuthState(AUTH_DIR);
  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined;
  }
  const socket = makeWASocket({
    auth,
    version,
    logger,
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: false,
    // The short first sync stays on: Baileys learns WhatsApp's newer user
    // ids (LIDs) from it, and without them group sends become unreliable.
    syncFullHistory: false,
    // While linking, the connection waits this long on each of WhatsApp's
    // link references before moving to the next. The default (20 s each,
    // about 2.5 minutes in all) left too little time to read a pairing code
    // and type it on the phone.
    qrTimeout: 90_000,
    cachedGroupMetadata: async (jid) => {
      const hit = groupCache.get(jid);
      return hit && Date.now() - hit.at < 5 * 60 * 1000 ? hit.meta : undefined;
    },
    getMessage: async (key) => sent.get(key.id),
  });
  sock = socket;
  let askedForCode = false;

  socket.ev.on("creds.update", saveCreds);

  socket.ev.on("connection.update", async (update) => {
    if (socket !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr && !socket.authState.creds.registered) {
      setStatus({ ready: false, reason: "not linked" });
      if (!BOT_NUMBER) {
        log("not linked: start with BOT_NUMBER set to the spare number to get a pairing code");
      } else if (!askedForCode && pairingTries < MAX_PAIRING_TRIES) {
        askedForCode = true;
        pairingTries++;
        try {
          const code = await socket.requestPairingCode(BOT_NUMBER);
          const shown = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
          log(`PAIRING CODE ${shown} (try ${pairingTries}): on the spare phone open WhatsApp, Linked devices, Link a device, Link with phone number instead, and type it`);
          await writeJsonAtomic(path.join(path.dirname(STATE_FILE), "wabot-pairing.json"), { code: shown, at: Date.now() });
        } catch (err) {
          log("pairing code request failed:", err?.message || err);
        }
      }
    }

    if (connection === "open") {
      reconnectDelay = 2000;
      pairingTries = 0;
      fsp.rm(path.join(path.dirname(STATE_FILE), "wabot-pairing.json"), { force: true }).catch(() => {});
      log(`connected as ${socket.user?.id}`);
      try {
        await ensureGroup();
      } catch (err) {
        log("could not set up the group:", err?.message || err);
        setStatus({ ready: false, reason: "no group" });
      }
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      setStatus({ ready: false, reason: `disconnected ${code ?? ""}`.trim() });
      if (!socket.authState.creds.registered && code !== DisconnectReason.restartRequired) {
        // Linking never finished: a pairing code ran out unused. The half
        // made session now fails to log in (WhatsApp answers 401, which looks
        // like a log out), so it is cleared and a fresh code asked for.
        await fsp.rm(AUTH_DIR, { recursive: true, force: true }).catch(() => {});
        await fsp.mkdir(AUTH_DIR, { recursive: true, mode: 0o700 }).catch(() => {});
        if (BOT_NUMBER && pairingTries >= MAX_PAIRING_TRIES) {
          setStatus({ ready: false, reason: "not linked" });
          log(`no pairing code was used after ${MAX_PAIRING_TRIES} tries; restart the bot for more`);
          return;
        }
        log("not linked yet, starting a fresh link");
        setTimeout(() => void connect().catch((err) => log("reconnect failed:", err?.message || err)), 2000);
        return;
      }
      if (code === DisconnectReason.loggedOut) {
        // The phone removed this device. The saved session is useless now;
        // linking again needs a person, so stop here and say so.
        log("logged out from the phone. Delete the auth folder and start with BOT_NUMBER to link again.");
        return;
      }
      const delay = code === DisconnectReason.restartRequired ? 0 : reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, 60_000);
      log(`connection closed (${code ?? "no code"}), reconnecting in ${Math.round(delay / 1000)} s`);
      setTimeout(() => void connect().catch((err) => log("reconnect failed:", err?.message || err)), delay);
    }
  });

  socket.ev.on("groups.update", (updates) => {
    for (const u of updates) groupCache.delete(u.id);
  });
  socket.ev.on("group-participants.update", (u) => groupCache.delete(u.id));

  socket.ev.on("messages.upsert", ({ messages, type }) => {
    if (type !== "notify") return;
    for (const m of messages) onMessage(m);
  });
}

// ---- the group -------------------------------------------------------------

async function groupMeta(jid) {
  const meta = await sock.groupMetadata(jid);
  groupCache.set(jid, { meta, at: Date.now() });
  return meta;
}

async function inviteFor(jid) {
  const code = await sock.groupInviteCode(jid);
  if (!code) throw new Error("no invite code");
  return `https://chat.whatsapp.com/${code}`;
}

async function createGroup() {
  const number = state.groups.length + 1;
  const subject = number === 1 ? GROUP_NAME : `${GROUP_NAME} ${number}`;
  const meta = await sock.groupCreate(subject, []);
  log(`created group "${subject}" ${meta.id}`);
  await sock.groupUpdateDescription(meta.id, GROUP_DESCRIPTION).catch((err) => log("description:", err?.message));
  // Only admins (the bot) may change the name, picture and description.
  await sock.groupSettingUpdate(meta.id, "locked").catch((err) => log("settings:", err?.message));
  state = { groups: [...state.groups.filter((g) => g !== meta.id), meta.id], current: meta.id };
  await writeJsonAtomic(STATE_FILE, state);
  return meta.id;
}

/**
 * Makes sure there is a group with room in it that the bot runs, and
 * publishes its invite. Picks up a group of ours made earlier (or one made
 * by hand on the spare phone with the same name) before making a new one.
 */
async function ensureGroup() {
  let jid = state.current;

  if (!jid) {
    const all = await sock.groupFetchAllParticipating();
    const ours = Object.values(all).filter((g) => g.subject === GROUP_NAME || g.subject?.startsWith(`${GROUP_NAME} `));
    for (const g of ours) {
      try {
        await inviteFor(g.id);
        jid = g.id;
        state = { groups: [...new Set([...state.groups, g.id])], current: g.id };
        await writeJsonAtomic(STATE_FILE, state);
        log(`using existing group "${g.subject}" ${g.id}`);
        break;
      } catch {
        // Not an admin there; not usable.
      }
    }
  }

  let invite = null;
  if (jid) {
    try {
      const meta = await groupMeta(jid);
      if (meta.participants.length >= GROUP_FULL_AT) {
        log(`group ${jid} is nearly full (${meta.participants.length}), starting another`);
        jid = null;
      } else {
        invite = await inviteFor(jid);
      }
    } catch (err) {
      log(`group ${jid} is not usable (${err?.message || err}), starting another`);
      jid = null;
    }
  }
  if (!jid) {
    jid = await createGroup();
    invite = await inviteFor(jid);
  }
  setStatus({ ready: true, invite, reason: null });
  log(`ready, invite ${invite}`);
}

// ---- answering codes -------------------------------------------------------

const queue = [];
let working = false;
// Senders already told they reached the day's limit, so they are told once.
const warned = new Set();

/** Who sent it, the same for all their devices (the :12 device part removed). */
function senderOf(m) {
  return (m.key.participant || m.key.remoteJid).replace(/:[0-9]+@/, "@");
}

const LIMIT_TEXT = `That is ${STICKERS_PER_DAY} stickers today, the most we can send to one person. Send the code again tomorrow.`;

function tellLimitOnce(m, sender) {
  if (warned.has(sender)) return false;
  warned.add(sender);
  setTimeout(() => warned.delete(sender), 24 * 60 * 60 * 1000).unref();
  return true;
}

function onMessage(m) {
  try {
    if (!m.message || m.key.fromMe) return;
    const chat = m.key.remoteJid;
    if (!chat || chat === "status@broadcast" || chat.endsWith("@newsletter") || chat.endsWith("@broadcast")) return;
    const isGroup = chat.endsWith("@g.us");
    if (isGroup && !state.groups.includes(chat)) return;
    if (!isGroup && !ANSWER_DIRECT) return;

    const code = findCode(messageText(m.message));
    if (!code) return;

    const sentAt = Number(m.messageTimestamp || 0);
    if (sentAt && Date.now() / 1000 - sentAt > STALE_MESSAGE_S) return;

    const sender = senderOf(m);
    if (!BURST.take(sender)) return;
    if (!DAILY.allowed(sender)) {
      if (tellLimitOnce(m, sender)) enqueue({ m, kind: "limit" });
      return;
    }
    if (queue.length >= MAX_QUEUE) {
      log("queue full, dropping a request");
      return;
    }
    enqueue({ m, kind: "sticker", code });
  } catch (err) {
    log("message handling failed:", err?.message || err);
  }
}

function enqueue(item) {
  queue.push(item);
  void pump();
}

async function pump() {
  if (working) return;
  working = true;
  try {
    while (queue.length > 0) {
      if (!status.ready) {
        // Disconnected: wait for the connection to come back, keeping the queue.
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      const item = queue.shift();
      try {
        if (item.kind === "limit") {
          await replyText(item.m, LIMIT_TEXT);
        } else {
          await deliver(item.m, item.code);
        }
      } catch (err) {
        log("send failed:", err?.message || err);
      }
      await new Promise((r) => setTimeout(r, SEND_GAP_MS));
    }
  } finally {
    working = false;
  }
}

function quoteOf(m) {
  return {
    stanzaId: m.key.id,
    participant: senderOf(m),
    quotedMessage: { conversation: messageText(m.message).slice(0, 200) },
  };
}

async function replyText(m, text) {
  await sock.sendMessage(m.key.remoteJid, { text }, { quoted: m });
}

async function react(m, emoji) {
  await sock.sendMessage(m.key.remoteJid, { react: { text: emoji, key: m.key } }).catch(() => {});
}

async function deliver(m, code) {
  const chat = m.key.remoteJid;
  const sender = senderOf(m);
  // Checked again here: several codes from one person can be waiting in
  // the queue at once, and each send below counts.
  if (!DAILY.allowed(sender)) {
    if (tellLimitOnce(m, sender)) await replyText(m, LIMIT_TEXT);
    return;
  }
  const folder = await claimSticker(STORE, code);
  if (!folder) {
    await react(m, "❌");
    await replyText(
      m,
      `That code has run out or was already used. Make a new sticker at ${PAGE} and send the new code.`,
    );
    return;
  }

  try {
    const webp = await fsp.readFile(path.join(folder, "sticker.webp"));
    const ogg = await fsp.readFile(path.join(folder, "sound.ogg")).catch(() => null);
    const upload = { upload: sock.waUploadToServer, logger };

    const { stickerMessage } = await prepareWAMessageMedia({ sticker: webp, mimetype: "image/webp" }, upload);
    let audioMessage = null;
    if (ogg) {
      ({ audioMessage } = await prepareWAMessageMedia(
        { audio: ogg, mimetype: "audio/ogg; codecs=opus", ptt: false },
        upload,
      ));
    }

    const content = soundStickerContent(stickerMessage, audioMessage, quoteOf(m));
    const message = generateWAMessageFromContent(chat, content, { userJid: sock.user.id });
    sent.set(message.key.id, message.message);
    if (sent.size > 500) sent.delete(sent.keys().next().value);
    await sock.relayMessage(chat, message.message, { messageId: message.key.id });
    DAILY.record(sender);
    log(`sent ${code} to ${chat.endsWith("@g.us") ? "group" : "direct"} ${ogg ? "with" : "without"} sound`);
    await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
  } catch (err) {
    log(`sending ${code} failed:`, err?.message || err);
    // Back where it was, so sending the code again tries again.
    await releaseSticker(STORE, folder, code);
    await react(m, "⚠️");
    await replyText(m, "That did not go through. Send the same code again in a minute.");
  }
}

// ---- housekeeping ----------------------------------------------------------

async function sweep() {
  const now = Date.now();
  // Claimed folders left by a crash mid send.
  try {
    const claimed = path.join(STORE, "claimed");
    for (const name of await fsp.readdir(claimed)) {
      const at = Number(name.split("-")[1]);
      if (!at || now - at > 30 * 60 * 1000) await fsp.rm(path.join(claimed, name), { recursive: true, force: true });
    }
  } catch {
    // Nothing claimed yet.
  }
  // Unused codes that ran out. The site sweeps these too, on its own schedule.
  try {
    const codes = path.join(STORE, "codes");
    for (const name of await fsp.readdir(codes)) {
      const folder = path.join(codes, name);
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(folder, "meta.json"), "utf8"));
        if (typeof meta.expiresAt === "number" && meta.expiresAt < now) {
          await fsp.rm(folder, { recursive: true, force: true });
        }
      } catch {
        // Partial or unreadable; the site's sweep decides on those.
      }
    }
  } catch {
    // No codes folder yet.
  }
}

await fsp.mkdir(path.join(STORE, "codes"), { recursive: true });
await fsp.mkdir(AUTH_DIR, { recursive: true, mode: 0o700 });
setInterval(publishStatus, 60_000);
setInterval(() => void sweep(), 5 * 60 * 1000);
// Check the group every half hour: still ours, still room, invite unchanged.
setInterval(() => {
  if (status.ready) void ensureGroup().catch((err) => log("group check failed:", err?.message || err));
}, 30 * 60 * 1000);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    status = { ...status, ready: false, reason: "stopped" };
    await publishStatus();
    process.exit(0);
  });
}

await publishStatus();
await connect();
