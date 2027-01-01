// The campaign in front of the Status compressor: who is asked, the codes, what
// counts as sent, and the words.
//
// Run: node --test test/campaign.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CAMPAIGN_DEFAULTS,
  campaignProblem,
  campaignSecret,
  checkValue,
  cleanCampaign,
  openBecause,
  readCampaign,
  signValue,
  writeCampaign,
} from "../src/lib/campaign-rules.ts";
import {
  VISIT_TTL_MS,
  canHavePosted,
  canMove,
  catchUp,
  codeMessage,
  codeWaits,
  countOne,
  countVisits,
  dropCodes,
  issueCode,
  isRef,
  makeRef,
  moveVisit,
  noteVisit,
  readVisit,
  shelveFilm,
  startVisit,
  sweepCampaign,
} from "../src/lib/campaign-store.ts";
import { CAMPAIGN_LANGS, CAMPAIGN_WORDS, EDITABLE_WORDS, FILM_CAPTION, FILM_MESSAGE } from "../src/content/campaign.ts";
import { shareKind, whatsAppWith } from "../src/lib/share-kind.ts";
import { findUnlock } from "../ops/wabot/campaign.mjs";

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "campaign-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const HOUR = 3_600_000;
const SECRET = "a secret for the tests only";
const LIMITS = { minutes: 30, codes: 3 };
const ORDER = {
  film: { name: "0123456789abcdef.mp4", width: 720, height: 1280, seconds: 59.5 },
  caption: "caption",
  message: "message",
  perPerson: 3,
};

// ---- who is asked

const running = { ...CAMPAIGN_DEFAULTS, on: true };
const facts = { secret: true, film: true, country: "LK", access: false };
const because = (settings = {}, other = {}, now = 1000) => openBecause({ ...running, ...settings }, { ...facts, ...other }, now);

test("only a first visit from a chosen country is asked", () => {
  assert.equal(because(), null);
  assert.equal(because({}, { access: true }), "access");
  for (const country of ["IN", "US", "GB", null, ""]) assert.equal(because({}, { country }), "country", String(country));
  assert.equal(because({ countries: ["LK", "MV"] }, { country: "MV" }), null);
});

test("whatever is missing on our side opens the page", () => {
  assert.equal(because({ on: false }), "off");
  assert.equal(because({ from: 2000 }), "early");
  assert.equal(because({ until: 1000 }), "over");
  assert.equal(because({ from: 1000, until: 1001 }), null);
  assert.equal(because({}, { secret: false }), "secret");
  assert.equal(because({}, { film: false }), "film");
  // Our WhatsApp being away, or out of films for the day, opens nothing.
  assert.equal(because({ filmsPerDay: 1 }, { bot: false, films: 10 }), null);
});

test("settings survive any file, and only safe ones are kept", (t) => {
  for (const raw of [null, undefined, 5, "x", [], {}]) assert.deepEqual(cleanCampaign(raw), CAMPAIGN_DEFAULTS);
  assert.equal(CAMPAIGN_DEFAULTS.on, false, "off until somebody switches it on");
  assert.deepEqual(CAMPAIGN_DEFAULTS.countries, ["LK"]);

  const file = path.join(temp(t), "data", "campaign.json");
  assert.deepEqual(readCampaign(file), CAMPAIGN_DEFAULTS, "no file");
  const mine = { ...CAMPAIGN_DEFAULTS, on: true, countries: ["LK", "IN"], until: 5000, caption: "one\n\ntwo", words: { si: { headline: "x" } } };
  writeCampaign(mine, file);
  assert.deepEqual(readCampaign(file), mine);
  fs.writeFileSync(file, "{broken");
  assert.deepEqual(readCampaign(file), CAMPAIGN_DEFAULTS, "a broken file is no campaign");

  const odd = cleanCampaign({
    on: "yes", id: "../x", film: "../../etc/passwd", link: "https://pasteandsave.com.evil.example/x", countries: ["sri lanka", 7],
    accessDays: 99999, codeMinutes: -4, filmsPerDay: "12", codesPerVisit: null, words: { si: { "__proto__x": "a", headline: 5 }, english: { a: "b" } },
  });
  assert.deepEqual(odd, { ...CAMPAIGN_DEFAULTS, accessDays: 400, codeMinutes: 5, filmsPerDay: 12, codesPerVisit: 1 });
  assert.deepEqual(cleanCampaign({ countries: ["lk", " LK", "mv"] }).countries, ["LK", "MV"]);
  assert.equal(cleanCampaign({ link: "https://pasteandsave.com/hd" }).link, "https://pasteandsave.com/hd");
});

test("a mistake in the admin's form is named, and not saved as something else", () => {
  const typed = (change) => campaignProblem({ ...CAMPAIGN_DEFAULTS, ...change });
  assert.equal(typed({}), null);
  assert.equal(typed({ countries: ["lk", "MV"], caption: "Look: {link}", from: 1000, until: 2000, filmsPerDay: 1000 }), null);
  for (const change of [
    { link: "https://example.com/x" },
    { link: "https://pasteandsave.com/?next=https://example.com" },
    { caption: "no place for the link" },
    { countries: [] },
    { countries: ["Sri Lanka"] },
    { from: 2000, until: 1000 },
    { id: "Big Name" },
    { codeMinutes: 500 },
    { accessDays: 0 },
    { filmsPerPerson: 1.5 },
  ]) {
    assert.match(typed(change) ?? "", /^[A-Z].*\.$/, JSON.stringify(change));
  }
  for (const nothing of [null, undefined, "x", 5]) assert.match(campaignProblem(nothing), /^Nothing/);
});

// ---- signed values

test("a signed value is good for its kind and its time, and cannot be made up", () => {
  const now = Date.now();
  const access = signValue(SECRET, "access", now + 1000);
  assert.equal(checkValue(SECRET, "access", access, now), true);
  assert.equal(checkValue(SECRET, "access", access, now + 1000), false, "run out");
  assert.equal(checkValue(SECRET, "pass", access, now), false, "another kind");
  assert.equal(checkValue("another secret", "access", access, now), false);
  assert.equal(checkValue("", "access", access, now), false, "no secret");
  const [v, , mac] = access.split(".");
  assert.equal(checkValue(SECRET, "access", `${v}.${(now + 9e9).toString(36)}.${mac}`, now), false, "a longer time");
  for (const odd of [undefined, null, "", "1", 7, {}, `${access}x`, access.slice(0, -1), "1.zzzzzzzz.", "x".repeat(5000)]) {
    assert.equal(checkValue(SECRET, "access", odd, now), false, String(odd).slice(0, 40));
  }
});

test("the secret is its own, or made from the admin panel's, or there is none", () => {
  assert.equal(campaignSecret({}), "");
  assert.equal(campaignSecret({ CAMPAIGN_SECRET: "short", ADMIN_SESSION_SECRET: "short" }), "");
  assert.equal(campaignSecret({ CAMPAIGN_SECRET: "0123456789abcdef", ADMIN_SESSION_SECRET: "fedcba9876543210" }), "0123456789abcdef");
  const made = campaignSecret({ ADMIN_SESSION_SECRET: "fedcba9876543210" });
  assert.match(made, /^[0-9a-f]{64}$/);
  assert.ok(!made.includes("fedcba9876543210"));
});

// ---- a visit

/** What the bot would write. */
const bot = (dir, visit, ...lines) =>
  fs.appendFileSync(path.join(dir, "campaign", "visits", `${visit.key}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
const visitAgain = (dir, cookie) => readVisit(dir, cookie);

test("a visit goes from the first look to its own access, one true step at a time", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { cookie, visit } = await startVisit(dir, { campaign: "siripala 1" }, now);
  assert.match(cookie, /^[0-9a-f]{32}$/);
  assert.equal(visit.state, "CAMPAIGN_LOCKED");
  const files = fs.readdirSync(path.join(dir, "campaign", "visits"));
  assert.ok(files.length === 1 && !files[0].includes(cookie), "the cookie itself is not on the disk");
  assert.ok(!fs.readFileSync(path.join(dir, "campaign", "visits", files[0]), "utf8").includes(cookie));

  let v = await issueCode(dir, visit, ORDER, LIMITS, now);
  assert.equal(v.state, "CODE_ISSUED");
  assert.match(v.code, /^[0-9a-f]{16}$/);
  assert.equal(findUnlock(codeMessage(v.code)), v.code, "the bot understands what the page asks people to send");
  const waiting = JSON.parse(fs.readFileSync(path.join(dir, "campaign", "codes", `${v.code}.json`), "utf8"));
  assert.deepEqual(waiting, { visit: v.key, expiresAt: now + 30 * 60_000, ...ORDER });

  v = await noteVisit(dir, v, "tapped", now + 1);
  assert.equal(v.tapped, now + 1);
  assert.equal((await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"])).state, "CODE_ISSUED", "nothing was sent yet");

  bot(dir, v, { t: now + 2, s: "CODE_RECEIVED" }, { t: now + 3, s: "VIDEO_SEND_PENDING", id: "3EB0A" });
  v = await visitAgain(dir, cookie);
  assert.deepEqual([v.state, v.film], ["VIDEO_SEND_PENDING", null]);
  assert.equal((await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"])).state, "VIDEO_SEND_PENDING", "on its way is not sent");

  bot(dir, v, { t: now + 4, s: "VIDEO_SENT", id: "3EB0A" });
  v = await visitAgain(dir, cookie);
  assert.deepEqual([v.state, v.film], ["VIDEO_SENT", "sent"]);
  bot(dir, v, { t: now + 5, s: "VIDEO_DELIVERED", id: "3EB0A" });
  v = await visitAgain(dir, cookie);
  assert.deepEqual([v.state, v.film], ["VIDEO_DELIVERED", "delivered"]);

  v = await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
  assert.equal(v.state, "ACCESS_UNLOCKED");
  const written = () => fs.readFileSync(path.join(dir, "campaign", "visits", files[0]), "utf8").trim().split("\n").length;
  const lines = written();
  v = await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
  assert.equal(written(), lines, "saying it twice adds nothing");
  await Promise.all(["tapped", "opened", "opened", "made", "made"].map((note) => noteVisit(dir, v, note)));
  assert.equal(written(), lines + 2, "each note is kept once");
});

test("the button is noted once for each code", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { visit } = await startVisit(dir, { campaign: "a 1" }, now);
  let v = await issueCode(dir, visit, ORDER, LIMITS, now);
  v = await noteVisit(dir, v, "tapped", now + 1);
  v = await noteVisit(dir, v, "tapped", now + 2);
  assert.equal(v.tapped, now + 1);
  v = await issueCode(dir, v, ORDER, LIMITS, now + 3);
  assert.equal(v.tapped, null, "a new code was not tapped yet");
  v = await noteVisit(dir, v, "tapped", now + 4);
  assert.equal(v.tapped, now + 4);
});

test("no step can be skipped or made up, and what the bot writes out of order is passed over", async (t) => {
  const dir = temp(t);
  for (const to of ["CODE_RECEIVED", "VIDEO_SENT", "VIDEO_DELIVERED", "USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]) {
    assert.equal(canMove("CAMPAIGN_LOCKED", to, false), false, to);
  }
  assert.equal(canMove("VIDEO_DELIVERED", "ACCESS_UNLOCKED", true), false, "not without saying so");
  assert.equal(canMove("ACCESS_UNLOCKED", "CODE_ISSUED", true), false);
  // The old way around the lock is gone, also for somebody who still has an old page open.
  for (const from of ["CAMPAIGN_LOCKED", "CODE_ISSUED", "VIDEO_DELIVERED"]) assert.equal(canMove(from, "ACCESS_GRANTED_WITHOUT_SHARING", true), false);

  const { cookie, visit } = await startVisit(dir, { campaign: "a 1" });
  bot(dir, visit, { t: 1, s: "ACCESS_UNLOCKED" }, { t: 2, s: "USER_SHARE_CONFIRMED" }, { t: 3, s: "NO_SUCH_STATE" });
  fs.appendFileSync(path.join(dir, "campaign", "visits", `${visit.key}.jsonl`), 'null\n7\n{"t":1}\n{"t":4,"s":"VIDEO_SE');
  assert.equal((await visitAgain(dir, cookie)).state, "CAMPAIGN_LOCKED");

  for (const odd of [undefined, "", "x", "../../etc/passwd", "a".repeat(33), cookie.toUpperCase() + "0"]) assert.equal(await readVisit(dir, odd), null);
  assert.equal(await readVisit(dir, "0".repeat(32)), null, "a visit nobody made");
});

test("the film can be taken straight from the page at any time, and only that opens the lock", async (t) => {
  const dir = temp(t);
  const lines = [
    [],
    [{ t: 1, s: "CODE_RECEIVED" }],
    [{ t: 1, s: "CODE_RECEIVED" }, { t: 2, s: "VIDEO_SEND_PENDING" }],
    [{ t: 1, s: "CODE_RECEIVED" }, { t: 2, s: "VIDEO_SEND_PENDING" }, { t: 3, s: "VIDEO_SENT" }],
    [{ t: 1, s: "CODE_RECEIVED" }, { t: 2, s: "VIDEO_DELIVERY_FAILED" }, { t: 3, s: "RETRY_AVAILABLE" }],
  ];
  for (const written of lines) {
    const { visit } = await startVisit(dir, { campaign: "a 1" });
    bot(dir, await issueCode(dir, visit, ORDER, LIMITS), ...written);
    await noteVisit(dir, visit, "direct");
    assert.equal((await moveVisit(dir, visit, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"])).state, "ACCESS_UNLOCKED");
  }
  // Without any code, as while our WhatsApp is away.
  const { visit } = await startVisit(dir, { campaign: "a 1" });
  const share = () => moveVisit(dir, visit, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
  assert.equal((await share()).state, "CAMPAIGN_LOCKED", "never took the film");
  await noteVisit(dir, visit, "direct");
  assert.equal((await noteVisit(dir, visit, "back")).direct, null, "closed the share menu again");
  assert.equal((await share()).state, "CAMPAIGN_LOCKED");
  await noteVisit(dir, visit, "direct");
  assert.equal((await share()).state, "ACCESS_UNLOCKED");
});

test("nobody is through sooner than a film can be posted", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { visit } = await startVisit(dir, { campaign: "a 1" }, now);
  assert.equal(canHavePosted(visit, now + HOUR), false, "has no film");
  const v = await issueCode(dir, visit, ORDER, LIMITS, now);
  // The first word of it counts, not the one that the phone has it.
  bot(dir, v, { t: now, s: "CODE_RECEIVED" }, { t: now, s: "VIDEO_SEND_PENDING" }, { t: now + 1000, s: "VIDEO_SENT" }, { t: now + 9000, s: "VIDEO_DELIVERED" });
  const sent = await moveVisit(dir, v, []);
  assert.deepEqual([10_999, 11_000].map((ms) => canHavePosted(sent, now + ms)), [false, true]);

  const { visit: other } = await startVisit(dir, { campaign: "a 1" }, now);
  await noteVisit(dir, other, "direct", now);
  const again = await noteVisit(dir, other, "direct", now + 5000);
  assert.deepEqual([12_999, 13_000].map((ms) => canHavePosted(again, now + ms)), [false, true], "the last time counts");
  const acted = (await startVisit(dir, { campaign: "a 1", preview: "act" }, now)).visit;
  assert.equal(canHavePosted(acted, now), true);
});

test("every browser gets a way to share that it has", () => {
  const chrome = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15";
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
  const kind = (agent, files, touchPoints = 5) => shareKind({ agent, files, touchPoints });
  assert.equal(kind(chrome, true), "film");
  assert.equal(kind(iphone, true), "film only");
  assert.equal(kind(mac, true), "film only", "an iPad");
  for (const inside of [chrome, iphone]) assert.equal(kind(inside, false), "link", "a browser inside another app");
  // The share menu of a computer has no Status in it.
  for (const computer of [mac, windows]) assert.equal(kind(computer, true, 0), "file");
  assert.equal(new URL(whatsAppWith("a & b\n❤️")).searchParams.get("text"), "a & b\n❤️");
});

test("codes: one at a time, a few for each visit, and they run out", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { cookie, visit } = await startVisit(dir, { campaign: "a 1" }, now);
  const [a, b] = await Promise.all([issueCode(dir, visit, ORDER, LIMITS, now), issueCode(dir, visit, ORDER, LIMITS, now)]);
  assert.notEqual(a.code, b.code);
  assert.deepEqual([codeWaits(dir, a.code), codeWaits(dir, b.code)], [false, true], "a new code takes the place of the old one");

  let v = await catchUp(dir, b, now + 29 * 60_000);
  assert.equal(v.state, "CODE_ISSUED");
  v = await catchUp(dir, b, now + 30 * 60_000);
  assert.equal(v.state, "RETRY_AVAILABLE");
  assert.equal(codeWaits(dir, b.code), false);
  const log = fs.readFileSync(path.join(dir, "campaign", "visits", `${visit.key}.jsonl`), "utf8");
  assert.match(log, /CODE_EXPIRED[^\n]*\n[^\n]*RETRY_AVAILABLE/);

  v = await issueCode(dir, v, ORDER, LIMITS, now);
  assert.deepEqual([v.state, v.codes], ["CODE_ISSUED", 3]);
  assert.equal((await issueCode(dir, v, ORDER, LIMITS, now)).code, v.code, "no fourth one");
  assert.equal((await readVisit(dir, cookie)).codes, 3);
});

test("the off switch takes waiting codes back, and a visit gets another one afterwards", async (t) => {
  const dir = temp(t);
  const { visit } = await startVisit(dir, { campaign: "a 1" });
  let v = await issueCode(dir, visit, ORDER, LIMITS);
  assert.equal((await catchUp(dir, v)).state, "CODE_ISSUED");
  await dropCodes(dir);
  assert.equal(codeWaits(dir, v.code), false);
  v = await catchUp(dir, v);
  assert.equal(v.state, "RETRY_AVAILABLE", "the page does not go on showing a dead code");
  v = await issueCode(dir, v, ORDER, LIMITS);
  assert.equal(codeWaits(dir, v.code), true);

  // The bot takes the code away just before it writes that it came.
  fs.rmSync(path.join(dir, "campaign", "codes", `${v.code}.json`));
  v = await catchUp(dir, v);
  bot(dir, v, { t: Date.now(), s: "CODE_RECEIVED" }, { t: Date.now(), s: "VIDEO_SEND_PENDING" }, { t: Date.now(), s: "VIDEO_SENT" });
  v = await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
  assert.deepEqual([v.film, v.state], ["sent", "ACCESS_UNLOCKED"], "a look in between does no harm");
  await dropCodes(temp(t));
});

test("a film the bot never answers for counts as failed, and a late answer still counts", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { cookie, visit } = await startVisit(dir, { campaign: "a 1" }, now);
  let v = await issueCode(dir, visit, ORDER, LIMITS, now);
  bot(dir, v, { t: now, s: "CODE_RECEIVED" }, { t: now, s: "VIDEO_SEND_PENDING" });
  v = await readVisit(dir, cookie);
  assert.equal((await catchUp(dir, v, now + 170_000)).state, "VIDEO_SEND_PENDING");
  v = await catchUp(dir, v, now + 200_000);
  assert.equal(v.state, "RETRY_AVAILABLE");
  assert.equal(v.film, null);
  bot(dir, v, { t: now + 210_000, s: "VIDEO_SENT" }, { t: now + 211_000, s: "VIDEO_DELIVERED" });
  v = await readVisit(dir, cookie);
  assert.deepEqual([v.state, v.film], ["VIDEO_DELIVERED", "delivered"]);

  // Asked for it again: the first film still allows going on.
  v = await issueCode(dir, v, ORDER, LIMITS, now);
  assert.deepEqual([v.state, v.film], ["CODE_ISSUED", "delivered"]);
  assert.equal((await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"])).state, "ACCESS_UNLOCKED");
});

test("an acted preview plays itself, without a code the bot could answer", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const { visit } = await startVisit(dir, { campaign: "a 1", preview: "act" }, now);
  let v = await issueCode(dir, visit, ORDER, LIMITS, now);
  assert.equal(codeWaits(dir, v.code), false);
  assert.equal((await catchUp(dir, v, now + 60_000)).state, "CODE_ISSUED", "waits for the button");
  v = await noteVisit(dir, v, "tapped", now);
  const at = async (ms) => (v = await catchUp(dir, v, now + ms)).state;
  assert.equal(await at(1000), "CODE_ISSUED");
  assert.equal(await at(2100), "CODE_RECEIVED");
  assert.equal(await at(3000), "VIDEO_SEND_PENDING");
  assert.equal(await at(9000), "VIDEO_DELIVERED");
  assert.equal((await moveVisit(dir, v, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"])).state, "ACCESS_UNLOCKED");
  assert.equal(await at(9000), "ACCESS_UNLOCKED");
});

test("visits are forgotten after two days, and only their steps are kept, without the previews", async (t) => {
  const dir = temp(t);
  const now = Date.now();
  const walk = async (preview, ...lines) => {
    const { visit } = await startVisit(dir, { campaign: "a 1", preview }, now);
    const v = await issueCode(dir, visit, ORDER, { ...LIMITS, minutes: 60 }, now);
    bot(dir, v, ...lines);
    return v;
  };
  const sent = [{ t: now, s: "CODE_RECEIVED" }, { t: now, s: "VIDEO_SEND_PENDING" }, { t: now, s: "VIDEO_SENT" }, { t: now, s: "VIDEO_DELIVERED" }];
  const a = await walk(null, { t: now, n: "tapped" }, { t: now, n: "tapped" }, ...sent);
  await moveVisit(dir, a, ["USER_SHARE_CONFIRMED", "ACCESS_UNLOCKED"]);
  await noteVisit(dir, a, "opened");
  await noteVisit(dir, a, "made");
  // Somebody who took the film from the page while ours was under way: it arrived all the same.
  const b = await walk(null, { t: now, n: "tapped" }, ...sent.slice(0, 2), { t: now, n: "direct" }, { t: now, n: "back" }, { t: now, n: "direct" }, { t: now, s: "USER_SHARE_CONFIRMED" }, { t: now, s: "ACCESS_UNLOCKED" }, ...sent.slice(2));
  // A new code before anybody tapped is our own doing. After a tap it was asked for.
  for (const tap of [[], [{ t: now, n: "tapped" }]]) await issueCode(dir, await walk(null, ...tap), ORDER, LIMITS, now);
  await walk("live", { t: now, n: "tapped" }, ...sent);

  await countOne(dir, "a 1", "eligible", now);
  await countOne(dir, "a 1", "eligible", now);
  await countOne(dir, "a 1", "referral", now);
  // A step that is not counted any more.
  fs.appendFileSync(path.join(dir, "campaign", "past.jsonl"), `${JSON.stringify({ t: now, c: "a 1", k: ["skipped"] })}\n`);
  const expected = { eligible: 2, referral: 1, shown: 4, tapped: 3, issued: 4, again: 1, received: 2, sent: 2, delivered: 2, direct: 1, shared: 2, opened: 1, made: 1 };
  assert.deepEqual(await countVisits(dir, "a 1", now - 1000), expected);
  assert.equal((await countVisits(dir, "a 2", now - 1000)).shown, 0, "another campaign");
  assert.equal((await countVisits(dir, "a 1", now + 1000, now + 2000)).shown, 0, "another time");

  await sweepCampaign(dir, now + HOUR - 1);
  assert.equal(fs.readdirSync(path.join(dir, "campaign", "visits")).length, 5, "too early");
  // Two at once, as the page and the API would.
  await Promise.all([1, 2].map(() => sweepCampaign(dir, now + VISIT_TTL_MS + HOUR)));
  assert.deepEqual(fs.readdirSync(path.join(dir, "campaign", "visits")), []);
  assert.deepEqual(fs.readdirSync(path.join(dir, "campaign", "codes")), []);
  assert.deepEqual(await countVisits(dir, "a 1", now - 1000), expected, "counted once each");
  const past = fs.readFileSync(path.join(dir, "campaign", "past.jsonl"), "utf8");
  for (const v of [a, b]) assert.ok(!past.includes(v.key) && !past.includes(v.code), "nothing that leads back to a visit");
  // A word from WhatsApp that comes after all that does not bring the visit back.
  await noteVisit(dir, a, "made");
  assert.deepEqual(fs.readdirSync(path.join(dir, "campaign", "visits")), []);
});

test("the film is put out for the bot under a name made from its contents", async (t) => {
  const dir = temp(t);
  const file = path.join(dir, "mine.mp4");
  fs.writeFileSync(file, "film");
  const [a, b] = await Promise.all([shelveFilm(dir, file), shelveFilm(dir, file)]);
  assert.equal(a, `${createHash("sha256").update("film").digest("hex").slice(0, 16)}.mp4`);
  assert.equal(a, b);
  assert.deepEqual(fs.readdirSync(path.join(dir, "campaign", "film")), [a]);
});

test("the word behind a shared link is ours or not counted", () => {
  const ref = makeRef(SECRET);
  assert.match(ref, /^[0-9a-f]{14}$/);
  assert.equal(isRef(SECRET, ref), true);
  assert.equal(isRef("another", ref), false);
  for (const odd of [undefined, "", "0".repeat(14), `${ref}0`, [ref], { a: 1 }]) assert.equal(isRef(SECRET, odd), false);
});

// ---- the words

test("the texts given by the owner are used letter for letter", () => {
  // Fingerprints made from the owner's own file, not from ours.
  const approved = [
    "33f05ff8b11ed633", // caption
    "545e6fbbbeb71998", // message
    "ea63741e93627bc4", // headline
    "37882f9713da812f", // body
    "d3f6249b331b390e", // get
    "77b20729aa7f7c4c", // sending
    "f72352fab852d0c2", // sent
    "f6cb944296c80c30", // next
    "d3a137a663a8b71f", // confirm
    "32fdc47e191f626b", // done
  ];
  const print = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);
  const si = CAMPAIGN_WORDS.si;
  assert.deepEqual(
    [FILM_CAPTION, FILM_MESSAGE, si.headline, si.body, si.get, si.sending, si.sent, si.next, si.confirm, si.done].map(print),
    approved,
  );
});

test("the film's caption and the visitor's own message stay apart", () => {
  assert.equal(FILM_CAPTION.split("{link}").length, 2, "the link once");
  assert.ok(!FILM_MESSAGE.includes("{link}") && !/https?:/.test(FILM_MESSAGE));
  for (const part of FILM_MESSAGE.split("\n\n").slice(1)) assert.ok(!FILM_CAPTION.includes(part));
});

test("every language has every word, and none of them claims what we cannot know", () => {
  assert.equal(CAMPAIGN_LANGS[0], "en");
  const names = Object.keys(CAMPAIGN_WORDS.si).sort();
  for (const lang of CAMPAIGN_LANGS) {
    const words = CAMPAIGN_WORDS[lang];
    assert.deepEqual(Object.keys(words).sort(), names, lang);
    for (const word of EDITABLE_WORDS) assert.ok(words[word], `${lang} ${word}`);
    const all = Object.values(words).flat().join("\n");
    assert.ok(Object.values(words).flat().every((text) => text.trim()), lang);
    assert.doesNotMatch(all, /verif|guarantee|unlimited|forever|hurry|only today|last chance|without sharing|another way/i, lang);
    // A dash is only in the two approved buttons.
    assert.ok(all.replaceAll("Video — Continue", "").search(/[–—]| - /) < 0, `${lang} has a dash`);
  }
  for (const text of [FILM_MESSAGE, ...Object.values(CAMPAIGN_WORDS.si).flat()]) assert.doesNotMatch(text, /උඩ|ඉහළ|ඉහත|පහළ|පහත|(^|\s)යට/m, "no above or below");
});
