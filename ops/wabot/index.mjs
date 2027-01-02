// PasteAndSave's WhatsApp sticker bot.
//
// The site makes a sticker with sound and files it under a code (see
// src/lib/sticker-codes.ts). A visitor sends the code in our WhatsApp group;
// this bot, linked to a spare WhatsApp number as one of its devices, sees the
// code, uploads the sticker's two files and answers with the sticker, sound
// included. It also tells the site, every minute, that it is up and what the
// group's invite link is; the site only hands out codes while it is.
//
// It also sends WhatsApp Status clips made on the site, by the same kind of
// code, but only in a private chat: a clip is somebody's own video. And it
// sends our campaign's film, see campaign.mjs.
//
// Runs on the server as its own pm2 process, from a copy of this folder at
// /opt/wabot. See README.md for linking a number and updating.

import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import pino from "pino";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  defaultReconnectPolicy,
  generateMessageIDV2,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  proto,
  // Not a React hook, whatever the name says; renamed so the site's lint
  // rules do not read it as one.
  useMultiFileAuthState as loadAuthState,
} from "baileys";
import { campaignBot, findUnlock } from "./campaign.mjs";
import {
  SenderLimit,
  checkSoundStickerEncoding,
  claimSticker,
  clipContent,
  clipsIn,
  codeKind,
  findCode,
  hidePeople,
  messageText,
  numberOf,
  releaseSticker,
  soundStickerContent,
  statusVerdict,
  testClip,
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
const CLIP_PAGE = "pasteandsave.com/whatsapp-status-video-compressor";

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
// The same for Status clips. A five minute video makes up to ten of them.
const CLIPS_PER_DAY = 20;
const DAILY_CLIPS = new SenderLimit(CLIPS_PER_DAY, 24 * 60 * 60 * 1000);
// A clip is up to 50 MB. A send stuck longer than this must not hold up the queue.
const CLIP_SEND_TIMEOUT_MS = 3 * 60 * 1000;
// Never more waiting than this; past it new requests are refused.
const MAX_QUEUE = 300;
// A pause between sends, so the number does not look like it is flooding.
const SEND_GAP_MS = 1200;
// A pairing code is asked for at most this many times per start.
const MAX_PAIRING_TRIES = 6;

const GROUP_DESCRIPTION =
  `Make a sticker with sound at ${PAGE}, then send the code it gives you here. ` +
  "This bot answers with your sticker within a few seconds. Messages without a code are not answered.";

const logger = pino({ level: process.env.WABOT_LOG_LEVEL || "warn", hooks: { streamWrite: hidePeople } });

function log(...parts) {
  console.log(new Date().toISOString(), ...parts.map((part) => hidePeople(String(part))));
}

let writes = 0;
async function writeJsonAtomic(file, value, mode = 0o666) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  // A name of its own each time, as two writes can come at the same moment.
  const temp = `${file}.${process.pid}-${++writes}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(value, null, 2), { mode });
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

let status = { ready: false, invite: null, number: null, reason: "starting" };

const campaign = campaignBot({
  store: STORE,
  // Apart from the codes, so nobody waits for the film behind somebody's long video.
  queue: lane(),
  send: async (chat, content, options) =>
    remember(await withTimeout(sock.sendMessage(chat, content, options), CLIP_SEND_TIMEOUT_MS)),
  newId: () => generateMessageIDV2(sock.user?.id),
  thumbnail,
  log,
});

// Until when WhatsApp keeps this number from sending.
let quietUntil = 0;

// A heartbeat from an old connection must never overwrite a newer close.
let publishing = Promise.resolve();
function publishStatus() {
  publishing = publishing.then(async () => {
    const now = { ...status, campaign: Date.now() >= quietUntil, films: campaign.films(), updatedAt: Date.now() };
    await writeJsonAtomic(path.join(STORE, "bot-status.json"), now);
  }).catch((err) => log("could not write the status file:", err?.message || err));
  return publishing;
}

function setStatus(next) {
  status = { ...status, ...next };
  void publishStatus();
}

// ---- the protocol fields ---------------------------------------------------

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
let connectionId = 0;
let groupTimer;
let stopping = false;
let saving = Promise.resolve();
const groupCache = new Map();
// Recently sent messages, for when a phone fails to decrypt one and asks for
// it again.
const sent = new Map();

function remember(message) {
  sent.set(message.key.id, message.message);
  if (sent.size > 500) sent.delete(sent.keys().next().value);
}

async function connect() {
  const { state: auth, saveCreds } = await loadAuthState(AUTH_DIR);
  const pairingFile = path.join(path.dirname(STATE_FILE), "wabot-pairing.json");
  let askedForCode = false;
  // Baileys can set registered and me before the phone confirms the pairing.
  const { pairingCode, account, signalIdentities, me } = auth.creds;
  const pending = pairingCode && !account && !signalIdentities?.length;
  let linked = Boolean(me?.id && !pending);
  let refused = false;
  // Keep the same socket, listeners, credentials and group delivery state on a
  // network drop. Baileys owns all reconnects and uses its tested Web version.
  const socket = makeWASocket({
    auth,
    autoConnect: false,
    reconnect(context) {
      if (stopping || refused) return false;
      // Unused phone codes can expire locally. Only renew while linking for
      // the first time. Never discard the auth directory on a socket close.
      if (!linked && askedForCode && context.statusCode === DisconnectReason.timedOut) {
        return pairingTries < MAX_PAIRING_TRIES ? 2000 : false;
      }
      return defaultReconnectPolicy(context);
    },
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
    getMessage: async (key) => (key.fromMe ? sent.get(key.id) : undefined),
  });
  sock = socket;

  socket.ev.on("creds.update", () => {
    saving = saving.then(() => saveCreds()).catch((err) => {
      log("credential save failed", err?.code || "unknown");
    });
  });

  socket.ev.on("connection.update", async (update) => {
    if (stopping) return;
    const { connection, lastDisconnect, qr, reachoutTimeLock: pause } = update;
    if (connection === "connecting") askedForCode = false;
    if (update.isNewLogin) linked = true;
    if (update.loginFailure) {
      const kind = update.loginFailure.kind;
      refused = ["logged-out", "temporarily-banned", "locked", "banned", "client-outdated", "bad-client"].includes(kind);
      log("WhatsApp login failed", kind);
    }

    if (pause) {
      // The website does not send anybody here for the campaign's film until this is over.
      quietUntil = pause.isActive ? (pause.timeEnforcementEnds?.getTime() || Date.now() + 24 * 60 * 60 * 1000) : 0;
      log(pause.isActive ? `WhatsApp pauses sending until ${new Date(quietUntil).toISOString()} (${pause.enforcementType})` : "WhatsApp lets this number send");
      void publishStatus();
    }

    if (qr && !linked) {
      setStatus({ ready: false, reason: "not linked" });
      if (!BOT_NUMBER) {
        log("not linked: start with BOT_NUMBER set to the spare number to get a pairing code");
      } else if (!askedForCode && pairingTries < MAX_PAIRING_TRIES) {
        askedForCode = true;
        pairingTries++;
        try {
          const attempt = connectionId;
          const code = await socket.requestPairingCode(BOT_NUMBER);
          if (attempt !== connectionId || linked || stopping) return;
          const shown = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
          await writeJsonAtomic(pairingFile, { code: shown, at: Date.now() }, 0o600);
          log(`pairing code available in ${pairingFile} (try ${pairingTries})`);
        } catch (err) {
          log("pairing code request failed:", err?.message || err);
        }
      }
    }

    if (connection === "open") {
      linked = true;
      pairingTries = 0;
      void fsp.rm(pairingFile, { force: true }).catch(() => {});
      log("WhatsApp connected");
      clearTimeout(groupTimer);
      void checkGroup(++connectionId);
    }

    if (connection === "close") {
      connectionId++;
      clearTimeout(groupTimer);
      groupCache.clear();
      void fsp.rm(pairingFile, { force: true }).catch(() => {});
      const code = lastDisconnect?.error?.output?.statusCode;
      const type = lastDisconnect?.error?.data?.attrs?.type;
      const detail = ["device_removed", "replaced"].includes(type) ? type : "";
      setStatus({ ready: false, invite: null, number: null, reason: `disconnected ${code ?? ""}`.trim() });
      log(`connection closed (${code ?? "unknown"})`, lastDisconnect?.initiatedBy || "unknown", detail);
      if (code === DisconnectReason.loggedOut) {
        log("WhatsApp removed this device. Phone approval is required to link it again.");
      }
    }
  });

  socket.ev.on("groups.update", (updates) => {
    for (const u of updates) groupCache.delete(u.id);
  });
  socket.ev.on("group-participants.update", (u) => groupCache.delete(u.id));

  socket.ev.on("messages.upsert", ({ messages, type }) => {
    // A receipt that comes right after sending can be folded into our own message.
    for (const m of messages) if (m.key.fromMe && m.status >= 3) campaign.arrived(m.key.id);
    if (type !== "notify") return;
    for (const m of messages) onMessage(m);
  });

  // What becomes of a message of ours: WhatsApp's server answers that it took it
  // or why not, and later the phone says that it has it (3) or showed it (4, 5).
  socket.ws?.on?.("CB:ack,class:message", ({ attrs }) => void campaign.answered(attrs.id, attrs.error));
  socket.ev.on("messages.update", (updates) => {
    for (const { key, update } of updates) if (key.fromMe && update.status >= 3) campaign.arrived(key.id);
  });
  // Register handlers before any connection events. The promise only rejects
  // if the initial connection ends without another retry.
  void socket.connect().catch((err) => {
    if (!stopping) log("WhatsApp connection stopped", err?.output?.statusCode ?? "unknown");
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
async function ensureGroup(id) {
  let jid = state.current;

  if (!jid) {
    const all = await sock.groupFetchAllParticipating();
    if (id !== connectionId) return;
    const ours = Object.values(all).filter((g) => g.subject === GROUP_NAME || g.subject?.startsWith(`${GROUP_NAME} `));
    for (const g of ours) {
      try {
        await inviteFor(g.id);
        if (id !== connectionId) return;
        jid = g.id;
        state = { groups: [...new Set([...state.groups, g.id])], current: g.id };
        await writeJsonAtomic(STATE_FILE, state);
        log(`using existing group "${g.subject}" ${g.id}`);
        break;
      } catch (err) {
        if (err?.output?.statusCode !== 403) throw err;
      }
    }
  }

  let invite = null;
  if (jid) {
    // A failed lookup is not evidence that the group needs replacing.
    const meta = await groupMeta(jid);
    if (id !== connectionId) return;
    if (meta.participants.length >= GROUP_FULL_AT) {
      log(`group ${jid} is nearly full (${meta.participants.length}), starting another`);
      jid = null;
    } else {
      invite = await inviteFor(jid);
    }
  }
  if (!jid) {
    if (id !== connectionId) return;
    jid = await createGroup();
    invite = await inviteFor(jid);
  }
  if (id !== connectionId) return;
  // The site offers Status clips only when it knows the number to send people to.
  const number = ANSWER_DIRECT ? numberOf(sock.user?.id) : null;
  setStatus({ ready: true, invite, number, reason: null });
  log("ready, group verified");
}

// Recheck while connected. A late response from a previous connection must
// never mark a removed device ready or schedule another group check.
async function checkGroup(id) {
  let delay = 30 * 60_000;
  try {
    await ensureGroup(id);
  } catch (err) {
    if (id !== connectionId) return;
    delay = 30_000;
    log("group check failed, retrying in 30 s", err?.output?.statusCode ?? "unknown");
    setStatus({ ready: false, reason: "no group" });
  }
  if (id === connectionId) groupTimer = setTimeout(() => void checkGroup(id), delay);
}

// ---- answering codes -------------------------------------------------------

/** A queue of things to do, one at a time, with a pause after each. */
function lane() {
  const queue = [];
  let working = false;
  const run = async () => {
    working = true;
    while (queue.length > 0) {
      if (!status.ready) {
        // Disconnected: wait for the connection to come back, keeping the queue.
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      try {
        await queue.shift()();
      } catch (err) {
        log("send failed:", err?.message || err);
      }
      await new Promise((r) => setTimeout(r, SEND_GAP_MS));
    }
    working = false;
  };
  return (work) => {
    if (queue.length >= MAX_QUEUE) return log("queue full, dropping a request");
    queue.push(work);
    if (!working) void run();
  };
}
const codes = lane();
// Senders already told they reached the day's limit, so they are told once.
const warned = new Set();

/** The same for all of somebody's devices (the :12 device part removed). */
const person = (jid) => jid.replace(/:[0-9]+@/, "@");

/** Who sent it. */
function senderOf(m) {
  return person(m.key.participant || m.key.remoteJid);
}

const LIMIT_TEXT = `That is ${STICKERS_PER_DAY} stickers today, the most we can send to one person. Make a new one tomorrow.`;
const CLIP_LIMIT_TEXT = `We can send one person ${CLIPS_PER_DAY} clips a day, and this is more than you have left today. You can still save them on the page.`;
const CLIP_STEPS_TEXT =
  "First time only: in WhatsApp open Settings, Storage and data, and set Media upload quality to HD.\n\n" +
  "To post it, hold the video and tap Forward, then choose My status. With several parts, hold the first, tap the others and forward them together. Do not crop or trim them.\n\n" +
  "If it looks blurry from another phone, save the video, send it to your own chat from your gallery with HD on, and forward that copy.";

async function tellLimitOnce(m, sender, text) {
  const key = `${sender} ${text}`;
  if (warned.has(key)) return;
  warned.add(key);
  setTimeout(() => warned.delete(key), 24 * 60 * 60 * 1000).unref();
  await replyText(m, text);
}

function onMessage(m) {
  try {
    if (!m.message || m.key.fromMe) return;
    const chat = m.key.remoteJid;
    if (chat === "status@broadcast") return checkStatus(m);
    if (!chat || chat.endsWith("@newsletter") || chat.endsWith("@broadcast")) return;
    const isGroup = chat.endsWith("@g.us");
    if (isGroup && !state.groups.includes(chat)) return;
    if (!isGroup && !ANSWER_DIRECT) return;

    const text = messageText(m.message);
    const code = findCode(text);
    const unlock = findUnlock(text);
    if (!code && !unlock) return;

    const sentAt = Number(m.messageTimestamp || 0);
    if (sentAt && Date.now() / 1000 - sentAt > STALE_MESSAGE_S) return;

    if (!BURST.take(senderOf(m))) return;
    if (unlock) void campaign.message(unlock, chat, senderOf(m));
    else codes(() => deliver(m, code));
  } catch (err) {
    log("message handling failed:", err?.message || err);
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
  // Checked here and not when the message arrives: several codes from one
  // person can be waiting in the queue at once, and each send counts.
  if ((await codeKind(STORE, code)) === "clip") return deliverClip(m, code, sender);
  if (!DAILY.allowed(sender)) return tellLimitOnce(m, sender, LIMIT_TEXT);
  const folder = await claimSticker(STORE, code);
  if (!folder) {
    await react(m, "❌");
    await replyText(
      m,
      `That code has run out or was already used. Make a new sticker at ${PAGE}, or a new Status clip at ${CLIP_PAGE}, and send the new code.`,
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
    remember(message);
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

/** The small picture shown before the clip is downloaded. Baileys tries itself without one. */
async function thumbnail(file) {
  try {
    const { stdout } = await promisify(execFile)(
      "ffmpeg",
      ["-v", "error", "-protocol_whitelist", "file,pipe", "-f", "mp4", "-i", file, "-frames:v", "1",
        "-vf", "scale=96:-2", "-q:v", "6", "-f", "mjpeg", "pipe:1"],
      { timeout: 20_000, maxBuffer: 1024 * 1024, encoding: "buffer" },
    );
    return stdout.toString("base64");
  } catch (err) {
    log("no thumbnail:", err?.message || err);
    return undefined;
  }
}

function withTimeout(work, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function deliverClip(m, code, sender) {
  const chat = m.key.remoteJid;
  if (chat.endsWith("@g.us")) {
    // Everyone in the group would see the video. The code is left unused.
    await replyText(m, "That code is for a video, so we only send it in a private chat. Use the Open WhatsApp button on the page.");
    return;
  }
  const folder = await claimSticker(STORE, code);
  if (!folder) {
    await replyText(m, `That code has run out or was already used. Make a new clip at ${CLIP_PAGE} and send the new code.`);
    return;
  }
  const today = DAILY_CLIPS.recent(sender).length;
  const first = today === 0;
  try {
    const clips = await clipsIn(folder);
    if (today + clips.length > CLIPS_PER_DAY) {
      await releaseSticker(STORE, folder, code);
      return tellLimitOnce(m, sender, CLIP_LIMIT_TEXT);
    }
    for (const [i, clip] of clips.entries()) {
      if (i > 0) await new Promise((r) => setTimeout(r, SEND_GAP_MS));
      const content = clipContent(clip, await thumbnail(clip.file));
      const message = await withTimeout(sock.sendMessage(chat, content), CLIP_SEND_TIMEOUT_MS);
      remember(message);
      DAILY_CLIPS.record(sender);
      if (clip.letter) watchStatus(m, testClip(clip.letter, message.message));
      await fsp.rm(clip.file, { force: true });
      log(`sent clip ${code} (${clip.width}x${clip.height}, ${content.seconds} s, ${i + 1} of ${clips.length})`);
    }
  } catch (err) {
    log(`sending clip ${code} failed:`, err?.message || err);
    await releaseSticker(STORE, folder, code);
    await replyText(m, "That did not go through. Send the same code again in a minute.");
    return;
  }
  await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
  // Once a day is enough: every message counts against the number.
  if (first) await replyText(m, CLIP_STEPS_TEXT);
}

// ---- what WhatsApp does to a clip on its way to Status ---------------------
//
// Only for test codes, which we make by hand (see README.md). For a day after
// one, the bot compares the Status videos of the person who used it with the
// clips it sent them, by file fingerprint, and tells them which ones came
// through untouched. It looks at nobody else's Status.

const WATCH_MS = 24 * 60 * 60 * 1000;
const watched = new Map();

function watchStatus(m, clip) {
  // WhatsApp knows a person by two ids and may use either.
  const ids = [m.key.remoteJid, m.key.remoteJidAlt].filter(Boolean).map(person);
  const clips = [...(watched.get(ids[0])?.clips ?? []), clip];
  for (const id of ids) watched.set(id, { m, clips, until: Date.now() + WATCH_MS });
}

function checkStatus(m) {
  const ids = [m.key.participant, m.key.participantAlt].filter(Boolean).map(person);
  const watch = ids.map((id) => watched.get(id)).find(Boolean);
  if (!watch || Date.now() > watch.until) return;
  const verdict = statusVerdict(m.message, watch.clips);
  if (!verdict) return;
  log(`status check: ${verdict}`);
  replyText(watch.m, verdict).catch((err) => log("could not tell the result:", err?.message || err));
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
  // Videos whose upload stopped halfway, an hour after their last part.
  const uploads = path.join(STORE, "uploads");
  for (const name of await fsp.readdir(uploads).catch(() => [])) {
    const folder = path.join(uploads, name);
    const at = (await fsp.stat(folder).catch(() => null))?.mtimeMs ?? now;
    if (now - at > 60 * 60 * 1000) await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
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

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    connectionId++;
    clearTimeout(groupTimer);
    status = { ...status, ready: false, reason: "stopped" };
    await publishStatus();
    await campaign.idle();
    await sock?.destroy();
    await saving;
    process.exit(0);
  });
}

await publishStatus();
await connect();
