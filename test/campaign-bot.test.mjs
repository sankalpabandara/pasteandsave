// The bot's part of the campaign: one film for each code, what counts as sent,
// and what happens when WhatsApp refuses or says nothing. No message leaves this
// computer.
//
// Run: node --test test/campaign-bot.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { campaignBot, findUnlock } from "../ops/wabot/campaign.mjs";
import { catchUp, codeMessage, codeWaits, issueCode, readVisit, shelveFilm, startVisit } from "../src/lib/campaign-store.ts";
import { readBotStatus, resetBotStatusCache } from "../src/lib/sticker-codes.ts";
import { startBot } from "./fake-whatsapp.mjs";

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "campaign-bot-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return dir;
};

test("the code is found however it is typed, and nothing else is taken for one", () => {
  const code = "0123456789abcdef";
  assert.equal(findUnlock(codeMessage(code)), code);
  for (const text of [`unlock ${code}`, `Unlock:${code.toUpperCase()}`, `  UNLOCK =  ${code} `, `hi\nUNLOCK\n${code}\nthanks`, `UNLOCK ${code}.`]) {
    assert.equal(findUnlock(text), code, text);
  }
  for (const text of ["", "UNLOCK", "UNLOCK 0123", `UNLOCK ${code}0`, `UNLOCK ${code}z`, code, `PASTEANDSAVE=${code}`, `UNLOCK ${code}${"x".repeat(3000)}`, null, 7]) {
    assert.equal(findUnlock(text), null, String(text).slice(0, 40));
  }
});

// ---- the campaign's part alone, step by step

const WAIT = 60_000;
const CHAT = "94770000001@s.whatsapp.net";

/** The campaign's part of the bot, with a queue that works at once and a WhatsApp that only takes notes. */
async function desk(t) {
  const store = temp(t);
  const original = path.join(store, "original.mp4");
  fs.writeFileSync(original, "the film");
  const name = await shelveFilm(store, original);
  const sent = [];
  const logs = [];
  const said = { failing: false, stepsFailing: false };
  // The first answer to a code, and how many other messages went out before it.
  const steps = [];
  let work = Promise.resolve();
  const bot = campaignBot({
    store,
    queue: (job) => void (work = work.then(job)),
    send: async (chat, content, options) => {
      if (content.video && said.failing) throw new Error("upload failed");
      if (/Your code is confirmed/.test(content.text)) {
        if (said.stepsFailing) throw new Error("no connection");
        return void steps.push({ chat, after: sent.length });
      }
      const fresh = content.video && !options.mediaCache.has("x");
      options?.mediaCache.set("x", "the upload");
      sent.push({ chat, ...(content.video ? { film: content, id: options.messageId, fresh } : { text: content.text }) });
    },
    newId: () => `ID${sent.length}-${Math.random()}`,
    thumbnail: async () => "small picture",
    log: (...parts) => logs.push(parts.join(" ")),
  });
  /** Until everything that was started is done. */
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await work;
      await new Promise((r) => setImmediate(r));
      await bot.idle();
    }
  };
  return {
    store, bot, sent, steps, logs, said, settle, name,
    async visit({ perPerson = 3, film = name } = {}) {
      const { cookie, visit } = await startVisit(store, { campaign: "a 1" });
      const order = { film: { name: film, width: 720, height: 1280, seconds: 59.5 }, caption: "the caption", message: "the message", perPerson };
      const { code } = await issueCode(store, visit, order, { minutes: 30, codes: 5 });
      return { code, now: () => readVisit(store, cookie) };
    },
    async say(code, chat = CHAT) {
      await bot.message(code, chat, chat);
      await settle();
    },
    states: async (v) => (({ state, film, why }) => [state, film, why])(await v.now()),
  };
}

test("one code gives the steps and one film with its caption, and the message only once WhatsApp took the film", async (t) => {
  const d = await desk(t);
  const v = await d.visit();
  await d.bot.message(v.code, CHAT, CHAT);
  await d.bot.message(v.code, CHAT, CHAT);
  await d.bot.message(v.code, "94770000002@s.whatsapp.net", "94770000002@s.whatsapp.net");
  await d.settle();
  assert.equal(d.sent.length, 1, "three times the same code, one film, and no message yet");
  assert.deepEqual(d.steps, [{ chat: CHAT, after: 0 }], "the steps once, before the film");
  const [{ film, id, chat }] = d.sent;
  assert.equal(chat, CHAT);
  assert.deepEqual(film, {
    video: { url: path.join(d.store, "campaign", "film", d.name) }, mimetype: "video/mp4",
    width: 720, height: 1280, seconds: 60, caption: "the caption", jpegThumbnail: "small picture",
  });
  assert.deepEqual(await d.states(v), ["VIDEO_SEND_PENDING", null, null], "handed over is not sent");
  assert.equal(d.bot.films(), 0);

  await d.bot.answered("another message", undefined);
  await d.bot.answered(id, undefined);
  await d.bot.answered(id, undefined);
  await d.settle();
  assert.deepEqual(await d.states(v), ["VIDEO_SENT", "sent", null]);
  assert.deepEqual(d.sent.slice(1), [{ chat: CHAT, text: "the message" }]);
  assert.equal(d.bot.films(), 1);

  d.bot.arrived(id);
  d.bot.arrived(id);
  await d.settle();
  assert.deepEqual(await d.states(v), ["VIDEO_DELIVERED", "delivered", null]);

  await d.say(v.code);
  assert.equal(d.sent.length, 2, "the same message again right after the film is not answered");
});

test("the receipt can come before the server's answer", async (t) => {
  const d = await desk(t);
  const v = await d.visit();
  await d.say(v.code);
  d.bot.arrived(d.sent[0].id);
  await d.settle();
  await d.bot.answered(d.sent[0].id, undefined);
  await d.settle();
  assert.deepEqual(await d.states(v), ["VIDEO_DELIVERED", "delivered", null]);
  assert.equal(d.sent.length, 2, "one film, one message");
});

test("the film is uploaded once for everybody, and again after something went wrong", async (t) => {
  const d = await desk(t);
  for (let i = 0; i < 3; i++) await d.say((await d.visit()).code);
  assert.deepEqual(d.sent.map((m) => m.fresh), [true, false, false]);
  await d.bot.answered(d.sent[2].id, "479");
  await d.settle();
  await d.say((await d.visit()).code);
  assert.equal(d.sent.at(-1).fresh, true);
});

test("a film WhatsApp refuses, or that cannot be uploaded, is not sent, and the same code works again", async (t) => {
  const d = await desk(t);
  const v = await d.visit();
  await d.say(v.code);
  await d.bot.answered(d.sent[0].id, "463");
  await d.settle();
  assert.deepEqual(await d.states(v), ["RETRY_AVAILABLE", null, "failed"]);
  assert.match(d.sent[1].text, /did not go through/);
  assert.equal(codeWaits(d.store, v.code), true);

  d.said.failing = true;
  await d.say(v.code);
  assert.deepEqual(await d.states(v), ["RETRY_AVAILABLE", null, "failed"]);
  assert.equal(codeWaits(d.store, v.code), true);

  d.said.failing = false;
  await d.say(v.code);
  const again = d.sent.at(-1);
  assert.ok(again.film);
  await d.bot.answered(again.id, undefined);
  await d.settle();
  assert.deepEqual((await d.states(v)).slice(0, 2), ["VIDEO_SENT", "sent"]);
  assert.equal(codeWaits(d.store, v.code), false);
});

test("without an answer for a minute it counts as failed, and a late answer takes the code away again", async (t) => {
  const d = await desk(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const v = await d.visit();
  await d.say(v.code);
  t.mock.timers.tick(WAIT - 1);
  await d.settle();
  assert.equal((await d.states(v))[0], "VIDEO_SEND_PENDING");
  t.mock.timers.tick(1);
  await d.settle();
  assert.deepEqual(await d.states(v), ["RETRY_AVAILABLE", null, "failed"]);
  assert.equal(codeWaits(d.store, v.code), true);

  await d.bot.answered(d.sent[0].id, undefined);
  await d.settle();
  assert.deepEqual((await d.states(v)).slice(0, 2), ["VIDEO_SENT", "sent"]);
  assert.equal(codeWaits(d.store, v.code), false, "it must not go out twice");
});

test("the film comes even when the steps could not be sent", async (t) => {
  const d = await desk(t);
  d.said.stepsFailing = true;
  const v = await d.visit();
  await d.say(v.code);
  assert.deepEqual([d.steps.length, d.sent.length], [0, 1]);
  assert.ok(d.sent[0].film);
  assert.deepEqual(await d.states(v), ["VIDEO_SEND_PENDING", null, null]);
});

test("one person gets a few films a day, from however many visits", async (t) => {
  const d = await desk(t);
  for (let i = 0; i < 2; i++) {
    await d.say((await d.visit({ perPerson: 2 })).code);
    await d.bot.answered(d.sent.findLast((m) => m.film).id, undefined);
    await d.settle();
  }
  const third = await d.visit({ perPerson: 2 });
  const before = d.sent.length;
  await d.say(third.code);
  assert.deepEqual(d.sent.slice(before).map((m) => Object.keys(m)), [["chat", "text"]], "an answer, no film");
  assert.match(d.sent.at(-1).text, /again today/);
  assert.equal(d.steps.length, 2, "and no steps for a film that does not come");
  assert.deepEqual(await d.states(third), ["RETRY_AVAILABLE", null, "limit"]);
  assert.equal(codeWaits(d.store, third.code), false);

  await d.say((await d.visit({ perPerson: 2 })).code, "94770000002@s.whatsapp.net");
  assert.ok(d.sent.at(-1).film, "somebody else still gets it");
});

test("old, used, made up and broken codes get an answer and no film", async (t) => {
  const d = await desk(t);
  const reply = async (code) => {
    const before = d.sent.length;
    await d.say(code);
    assert.equal(d.sent.length, before + 1, code);
    assert.match(d.sent.at(-1).text, /run out or was already used/);
  };
  await reply("ffffffffffffffff");
  const file = (code) => path.join(d.store, "campaign", "codes", `${code}.json`);
  const change = async (to) => {
    const { code } = await d.visit();
    fs.writeFileSync(file(code), JSON.stringify({ ...JSON.parse(fs.readFileSync(file(code), "utf8")), ...to }));
    return code;
  };
  await reply(await change({ expiresAt: Date.now() - 1 }));
  await reply(await change({ visit: "../../../etc/passwd" }));
  const film = { width: 1, height: 1, seconds: 1 };
  await reply(await change({ film: { ...film, name: "../../visits/x.jsonl" } }));
  await reply(await change({ film: { ...film, name: "/etc/passwd" } }));
  await reply(await change({ film: null }));
  const { code } = await d.visit();
  fs.writeFileSync(file(code), "{");
  await reply(code);
});

test("in a group the film is not sent and the code stays good", async (t) => {
  const d = await desk(t);
  const v = await d.visit();
  await d.say(v.code, "1@g.us");
  assert.match(d.sent[0].text, /private chat/);
  assert.equal(codeWaits(d.store, v.code), true);
  await d.say(v.code);
  assert.ok(d.sent[1].film);
});

test("no number and no text is written down or logged", async (t) => {
  const d = await desk(t);
  const v = await d.visit();
  await d.say(v.code);
  await d.bot.answered(d.sent[0].id, undefined);
  d.bot.arrived(d.sent[0].id);
  await d.settle();
  const files = fs.readdirSync(d.store, { recursive: true }).filter((f) => fs.statSync(path.join(d.store, f)).isFile());
  const all = files.map((f) => `${f}\n${fs.readFileSync(path.join(d.store, f), "utf8")}`).join("\n") + d.logs.join("\n");
  assert.match(all, /VIDEO_DELIVERED/);
  assert.doesNotMatch(all, /9477|whatsapp\.net|the caption|the message|UNLOCK/);
});

test("the count of films survives a restart, for a day", async (t) => {
  const d = await desk(t);
  await d.say((await d.visit()).code);
  await d.bot.answered(d.sent[0].id, undefined);
  await d.settle();
  const file = path.join(d.store, "campaign", "films.json");
  fs.writeFileSync(file, JSON.stringify([Date.now() - 25 * 3_600_000, ...JSON.parse(fs.readFileSync(file, "utf8"))]));
  const again = campaignBot({ store: d.store });
  assert.equal(again.films(), 1);
  fs.writeFileSync(file, "broken");
  assert.equal(campaignBot({ store: d.store }).films(), 0);
});

// ---- the whole bot

test("the whole bot: from the visitor's message to the receipt, and the site knows", { timeout: 60_000 }, async (t) => {
  const { bot, store, say, next, until, log } = await startBot(t, temp(t));
  resetBotStatusCache();
  assert.deepEqual([readBotStatus(store).campaign, readBotStatus(store).films], [true, 0]);

  const original = path.join(store, "original.mp4");
  fs.writeFileSync(original, "the film");
  const film = { name: await shelveFilm(store, original), width: 720, height: 1280, seconds: 59.5 };
  const visit = async () => {
    const begun = await startVisit(store, { campaign: "a 1" });
    const { code } = await issueCode(store, begun.visit, { film, caption: "the caption", message: "the message", perPerson: 3 }, { minutes: 30, codes: 5 });
    const now = async () => catchUp(store, await readVisit(store, begun.cookie));
    return { code, reaches: (state) => until(async () => (await now()).state === state, `never ${state}`) };
  };

  const one = await visit();
  say("1@g.us", codeMessage(one.code));
  assert.match((await next()).text, /private chat/);
  const [first, second] = ["200000000000001@lid", "94770000002@s.whatsapp.net"];
  say(first, codeMessage(one.code));
  const steps = await next();
  assert.equal(steps.chat, first);
  assert.match(steps.text, /Your code is confirmed[^]*1\. Hold the video[^]*3\. Go back to the website/);
  assert.deepEqual(await next(), { chat: first, clip: "the film", width: 720, height: 1280, seconds: 60, caption: "the caption" });
  await one.reaches("VIDEO_DELIVERED");
  assert.deepEqual(await next(), { chat: first, text: "the message" });

  bot.send({ refusing: "463" });
  const two = await visit();
  say(second, codeMessage(two.code));
  assert.match((await next()).text, /Your code is confirmed/);
  assert.ok((await next()).clip);
  await two.reaches("RETRY_AVAILABLE");
  assert.match((await next()).text, /did not go through/);
  bot.send({ refusing: null });
  say(second, codeMessage(two.code));
  assert.match((await next()).text, /Your code is confirmed/);
  assert.ok((await next()).clip);
  await two.reaches("VIDEO_DELIVERED");

  assert.match(log(), /WhatsApp refused the film \(463\)/);
  assert.match(log(), /"remoteJid":"someone@lid"[^]*"remoteJid":"someone@s.whatsapp.net"/);
  assert.doesNotMatch(log(), /20000000|9477|the caption|the message/);
});
