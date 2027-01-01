// The campaign in front of the Status compressor. Somebody sends UNLOCK and a
// code in a private chat, and gets the steps, our film with its caption, and
// after it a message of thanks. The site makes the codes and reads what is
// written here (src/lib/campaign-store.ts).
//
// The bot writes down what WhatsApp told it and nothing more. VIDEO_SENT means
// WhatsApp's server took the film from us, VIDEO_DELIVERED that the phone has
// it. Whether anybody shared it cannot be known, and the bot never looks.
//
// Nothing here needs a connection, so the tests run it with a stand in.

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { SenderLimit, clipContent } from "./lib.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
// Without an answer from WhatsApp for this long, the film did not go through.
const ANSWER_MS = 60_000;
// The same message sent again within this time of its film is not answered.
const TWICE_MS = 2 * 60_000;
// The film is uploaded once and sent to everybody from there, for this long.
const UPLOAD_MS = DAY_MS / 2;

// Two languages in one, as the bot does not know who reads it.
const REPLIES = {
  confirmed:
    "✅ Code එක confirm වුණා. වීඩියෝ එකයි Caption එකයි දැන් එනවා.\n\n" +
    "1. වීඩියෝ එක ටිකක් වෙලා ඔබාගෙන ඉඳලා Forward ඔබන්න.\n" +
    "2. My status තෝරලා Send කරන්න. වීඩියෝ එක කපන්න එපා.\n" +
    "3. ආයෙත් website එකට ගිහින් Continue ඔබන්න.\n\n" +
    "Your code is confirmed. The video and its caption are on the way.\n\n" +
    "1. Hold the video and tap Forward.\n" +
    "2. Choose My status and send it. Do not trim the video.\n" +
    "3. Go back to the website and tap Continue.",
  usedUp:
    "ඒ message එකේ කාලය ඉවරයි, නැත්නම් කලින් පාවිච්චි කරලා. Website එකෙන් අලුත් එකක් ගන්න.\n\n" +
    "That message has run out or was already used. Get a new one on the website.",
  failed:
    "වීඩියෝ එක යවන්න බැරි වුණා. විනාඩියකින් ඒ message එකම ආයෙත් එවන්න.\n\n" +
    "The video did not go through. Send the same message again in a minute.",
  limit:
    "අද මේ වීඩියෝ එක තව යවන්න බෑ. කලින් ආපු එක මේ chat එකේ තියෙනවා.\n\n" +
    "We cannot send this video to you again today. The one from before is in this chat.",
  privateOnly:
    "මේක private chat එකකට විතරයි එවන්න පුළුවන්. Website එකේ button එකෙන් chat එක open කරන්න.\n\n" +
    "We only send this in a private chat. Open it with the button on the website.",
};

const UNLOCK = /UNLOCK[\s:=]*([0-9a-f]{16})(?![0-9a-z])/i;

/** The campaign's code in a message, however it was typed, or null. */
export function findUnlock(text) {
  if (typeof text !== "string" || text.length > 2000) return null;
  return UNLOCK.exec(text)?.[1].toLowerCase() ?? null;
}

/**
 * store      the folder shared with the site
 * queue      takes work to do when it is its turn
 * send       (chat, content, options) sends one message, and throws when it cannot
 * newId      an id for a message, chosen before it is sent: WhatsApp's answer names it
 * thumbnail  (file) the small picture of a video, or undefined
 */
export function campaignBot({ store, queue, send, newId, thumbnail, log }) {
  const dir = path.join(store, "campaign");
  const codeFile = (code) => path.join(dir, "codes", `${code}.json`);
  const countFile = path.join(dir, "films.json");

  // Codes whose film is on its way.
  const busy = new Set();
  // Films WhatsApp still has something to say about, by message id.
  const out = new Map();
  // Who got how many today. Only in memory: no number is ever written down.
  const people = new SenderLimit(Infinity, DAY_MS);
  // What Baileys keeps of the upload (its mediaCache).
  const uploads = new Map();
  let uploadedAt = 0;
  const pictures = new Map();

  let films = [];
  try {
    films = JSON.parse(fs.readFileSync(countFile, "utf8")).filter(Number.isFinite);
  } catch {
    // None yet.
  }
  const today = () => films.filter((t) => Date.now() - t < DAY_MS);

  // One write at a time, so a visit's lines stand in the order things happened.
  let writing = Promise.resolve();
  const write = (work) =>
    (writing = writing.then(work).catch((err) => {
      // The site forgets a visit after two days.
      if (err.code !== "ENOENT") log("campaign: could not write:", err.message);
    }));

  const note = (visit, ...lines) =>
    write(async () => {
      const text = lines.map((line) => `${JSON.stringify({ t: Date.now(), ...line })}\n`).join("");
      const file = await fsp.open(path.join(dir, "visits", `${visit}.jsonl`), fs.constants.O_WRONLY | fs.constants.O_APPEND);
      await file.appendFile(text).finally(() => file.close());
    });

  /** Takes a code, which works once. null when there is no such code, or its time is over. */
  async function take(code) {
    try {
      const order = JSON.parse(await fsp.readFile(codeFile(code), "utf8"));
      await fsp.unlink(codeFile(code));
      const good =
        order.expiresAt > Date.now() && /^[0-9a-f]{32}$/.test(order.visit) && /^[0-9a-f]{16}\.mp4$/.test(order.film.name);
      return good ? order : null;
    } catch {
      return null;
    }
  }

  async function sendFilm(job) {
    const { order, chat, sender } = job;
    if (people.recent(sender).length >= order.perPerson) return fail(job, "limit");
    // A word back at once, as the film takes a moment. The film does not wait for more than that.
    await send(chat, { text: REPLIES.confirmed }).catch((err) => log("campaign: could not send the steps:", err?.message || err));
    job.id = newId();
    out.set(job.id, job);
    setTimeout(() => out.delete(job.id), DAY_MS).unref();
    await note(order.visit, { s: "VIDEO_SEND_PENDING", id: job.id });
    if (Date.now() - uploadedAt > UPLOAD_MS) {
      uploads.clear();
      uploadedAt = Date.now();
    }
    try {
      const file = path.join(dir, "film", order.film.name);
      const picture = pictures.get(file) ?? (await thumbnail(file));
      if (picture) pictures.set(file, picture);
      const content = clipContent({ ...order.film, file, caption: order.caption }, picture);
      await send(chat, content, { messageId: job.id, mediaCache: uploads });
      if (!job.sent && !job.failed) job.timer = setTimeout(() => void fail(job, "failed"), ANSWER_MS).unref();
    } catch (err) {
      log("campaign: could not send the film:", err?.message || err);
      await fail(job, "failed");
    }
  }

  async function fail(job, why) {
    if (job.sent || job.failed) return;
    job.failed = true;
    clearTimeout(job.timer);
    if (why === "failed") {
      // The stored upload may be the reason.
      uploads.clear();
      // Back where it was, so the same message works again.
      const file = codeFile(job.code);
      await write(async () => {
        await fsp.writeFile(`${file}.tmp`, JSON.stringify(job.order), { mode: 0o600 });
        await fsp.rename(`${file}.tmp`, file);
      });
    }
    busy.delete(job.code);
    void note(job.order.visit, { s: "VIDEO_DELIVERY_FAILED", why }, { s: "RETRY_AVAILABLE" });
    queue(() => send(job.chat, { text: REPLIES[why] }));
  }

  function accepted(job) {
    job.sent = true;
    clearTimeout(job.timer);
    void note(job.order.visit, { s: "VIDEO_SENT", id: job.id });
    log("campaign: film sent");
    people.record(job.sender);
    films = [...today(), Date.now()];
    void write(() => fsp.writeFile(countFile, JSON.stringify(films)));
    // It went through after all, so the code that was put back must not send it twice.
    if (job.failed) void write(() => fsp.rm(codeFile(job.code), { force: true }));
    setTimeout(() => busy.delete(job.code), TWICE_MS).unref();
    queue(() => send(job.chat, { text: job.order.message }));
  }

  return {
    /** Films sent in the last 24 hours. */
    films: () => today().length,

    /** When everything so far is written down. */
    idle: () => writing,

    /** A code came in. */
    async message(code, chat, sender) {
      if (chat.endsWith("@g.us")) return queue(() => send(chat, { text: REPLIES.privateOnly }));
      if (busy.has(code)) return;
      busy.add(code);
      const order = await take(code);
      if (!order) {
        busy.delete(code);
        return queue(() => send(chat, { text: REPLIES.usedUp }));
      }
      void note(order.visit, { s: "CODE_RECEIVED" });
      queue(() => sendFilm({ code, order, chat, sender }));
    },

    /** WhatsApp's server answered for a message of ours. */
    async answered(id, error) {
      const job = out.get(id);
      if (!job || job.sent) return;
      if (!error) return accepted(job);
      log(`campaign: WhatsApp refused the film (${error})`);
      await fail(job, "failed");
    },

    /** A phone told WhatsApp it has a message of ours. */
    arrived(id) {
      const job = out.get(id);
      if (!job) return;
      out.delete(id);
      // This can come before the server's own answer.
      if (!job.sent) accepted(job);
      void note(job.order.visit, { s: "VIDEO_DELIVERED", id });
    },
  };
}
