// What happened in each visit to the campaign, and the codes that connect a
// visit in the browser to a message in WhatsApp.
//
// The site and the bot (ops/wabot/campaign.mjs) are two programs that share
// only this folder:
//
//   <store>/campaign/visits/<key>.jsonl  one line for everything that happened
//   <store>/campaign/codes/<code>.json   a code that waits for its message
//   <store>/campaign/film/<name>.mp4     the film, put here for the bot
//   <store>/campaign/past.jsonl          one line per finished visit, for the counts
//
// Both add lines to a visit. The bot writes down what WhatsApp told it. Whether
// that moves the visit on is decided here, in one table, every time the lines
// are read, so the order of two programs writing at once does not matter.
//
// key is made from the visitor's cookie, which is not kept. Nothing here says
// who somebody is: no phone number, no address, no name.
//
// No relative imports, so the tests can load this file on its own.

import { createHash, createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

// ---- the states ------------------------------------------------------------

const AGAIN = ["CODE_ISSUED", "USER_SHARE_CONFIRMED"];

/** Which state can follow which. Anything else in a visit's lines is passed over. */
const NEXT: Record<string, string[]> = {
  NEW_VISITOR: ["ELIGIBILITY_CHECKED"],
  ELIGIBILITY_CHECKED: ["CAMPAIGN_LOCKED"],
  CAMPAIGN_LOCKED: AGAIN,
  CODE_ISSUED: [...AGAIN, "CODE_RECEIVED", "CODE_EXPIRED", "VIDEO_DELIVERED"],
  CODE_RECEIVED: ["VIDEO_SEND_PENDING", "VIDEO_DELIVERY_FAILED", "USER_SHARE_CONFIRMED"],
  VIDEO_SEND_PENDING: ["VIDEO_SENT", "VIDEO_DELIVERY_FAILED", "USER_SHARE_CONFIRMED"],
  VIDEO_SENT: [...AGAIN, "VIDEO_DELIVERED", "VIDEO_DELIVERY_FAILED"],
  VIDEO_DELIVERED: AGAIN,
  CODE_EXPIRED: ["RETRY_AVAILABLE"],
  VIDEO_DELIVERY_FAILED: ["RETRY_AVAILABLE"],
  // The same code can be sent again, and WhatsApp's answer can come late.
  RETRY_AVAILABLE: [...AGAIN, "CODE_RECEIVED", "VIDEO_SENT", "VIDEO_DELIVERED"],
  USER_SHARE_CONFIRMED: ["ACCESS_UNLOCKED"],
  ACCESS_UNLOCKED: [],
};

export type CampaignState =
  | "NEW_VISITOR"
  | "ELIGIBILITY_CHECKED"
  | "CAMPAIGN_LOCKED"
  | "CODE_ISSUED"
  | "CODE_RECEIVED"
  | "VIDEO_SEND_PENDING"
  /** WhatsApp took the film from us. */
  | "VIDEO_SENT"
  /** The visitor's phone told WhatsApp it has the film. Nothing else counts. */
  | "VIDEO_DELIVERED"
  | "CODE_EXPIRED"
  | "VIDEO_DELIVERY_FAILED"
  | "RETRY_AVAILABLE"
  /** The visitor says they shared it. Nobody can check that. */
  | "USER_SHARE_CONFIRMED"
  | "ACCESS_UNLOCKED";

/** sent: WhatsApp took it. delivered: the phone has it. */
export type FilmProof = "sent" | "delivered" | null;

export function canMove(from: CampaignState, to: CampaignState, hasFilm: boolean): boolean {
  // Nobody can have shared a film they never got.
  return NEXT[from].includes(to) && (to !== "USER_SHARE_CONFIRMED" || hasFilm);
}

/**
 * Things that change no state. direct: the visitor takes the film straight from
 * the page to share it, back: they closed that without sharing. The others are
 * only counted: the button was tapped, a video of their own was opened, its clip
 * is finished.
 */
export type VisitNote = "tapped" | "direct" | "back" | "opened" | "made";
/** act: plays itself without WhatsApp. live: the real thing, for the admin to try. */
export type PreviewKind = "act" | "live";

type VisitLine = {
  t: number;
  s?: CampaignState;
  n?: VisitNote;
  campaign?: string;
  preview?: PreviewKind;
  code?: string;
  until?: number;
  /** WhatsApp's own id of the message with the film. */
  id?: string;
  why?: string;
};

export type Visit = {
  key: string;
  campaign: string;
  preview: PreviewKind | null;
  began: number;
  state: CampaignState;
  /** When it got there. */
  since: number;
  film: FilmProof;
  /** When the film was sent. */
  filmAt: number | null;
  /** When the visitor last took the film straight from the page. */
  direct: number | null;
  /** Why the last film could not be sent: "limit" when the person had enough of them today. */
  why: string | null;
  code: string | null;
  codeUntil: number;
  codes: number;
  /** When the button for the present code was tapped. */
  tapped: number | null;
};

const hasFilm = (visit: Visit) => visit.film !== null || visit.direct !== null;

/** Putting a film on a Status takes longer than this: from the chat we sent it to, and straight from the page. */
const FORWARD_MS = 10_000;
const DIRECT_MS = 8_000;

/** Whether the visitor can have posted the film by now. This is as much as anybody can check. */
export const canHavePosted = (visit: Visit, now = Date.now()) =>
  visit.preview === "act" ||
  (visit.filmAt !== null && now - visit.filmAt >= FORWARD_MS) ||
  (visit.direct !== null && now - visit.direct >= DIRECT_MS);

/** Reads a visit from its lines. null when they do not begin like one. */
export function foldVisit(key: string, lines: VisitLine[]): Visit | null {
  const [first] = lines;
  if (first?.s !== "NEW_VISITOR") return null;
  const visit: Visit = {
    key,
    campaign: first.campaign ?? "",
    preview: first.preview ?? null,
    began: first.t,
    state: "NEW_VISITOR",
    since: first.t,
    film: null,
    filmAt: null,
    direct: null,
    why: null,
    code: null,
    codeUntil: 0,
    codes: 0,
    tapped: null,
  };
  for (const line of lines.slice(1)) {
    if (line.n === "tapped") visit.tapped ??= line.t;
    else if (line.n === "direct") visit.direct = line.t;
    else if (line.n === "back") visit.direct = null;
    if (!line.s) continue;
    // True whatever state the visit is in.
    if (line.s === "VIDEO_DELIVERED") visit.film = "delivered";
    else if (line.s === "VIDEO_SENT") visit.film ??= "sent";
    if (visit.film) visit.filmAt ??= line.t;
    if (!canMove(visit.state, line.s, hasFilm(visit))) continue;
    visit.state = line.s;
    visit.since = line.t;
    if (line.s === "CODE_ISSUED") {
      visit.code = line.code ?? null;
      visit.codeUntil = line.until ?? 0;
      visit.codes++;
      visit.tapped = null;
      visit.why = null;
    } else if (line.s === "VIDEO_DELIVERY_FAILED") {
      visit.why = line.why ?? "failed";
    }
  }
  return visit;
}

// ---- the files -------------------------------------------------------------

/** A visit is forgotten two days after its last step, finished or not. */
export const VISIT_TTL_MS = 48 * 60 * 60 * 1000;
/** Without a word from the bot for this long, the film is not coming. */
const PENDING_MS = 3 * 60 * 1000;
/** More codes than this at once is not people. */
const MAX_WAITING = 5000;

const folder = (dir: string, name: string) => path.join(dir, "campaign", name);
const visitFile = (dir: string, key: string) => path.join(folder(dir, "visits"), `${key}.jsonl`);
const codeFile = (dir: string, code: string) => path.join(folder(dir, "codes"), `${code}.json`);

/** What a cookie's visit is filed under, or null for anything that is not one of our cookies. */
export function visitKey(cookie: string | undefined): string | null {
  if (!cookie || !/^[0-9a-f]{32}$/.test(cookie)) return null;
  return createHash("sha256").update(cookie).digest("hex").slice(0, 32);
}

async function readLines(file: string): Promise<VisitLine[]> {
  const text = await fsp.readFile(file, "utf8").catch(() => "");
  return text.split("\n").flatMap((line) => {
    try {
      const value = JSON.parse(line) as VisitLine | null;
      return value && typeof value.t === "number" ? [value] : [];
    } catch {
      // An empty line, or one cut short by a full disk.
      return [];
    }
  });
}

async function addLines(dir: string, key: string, ...lines: VisitLine[]): Promise<void> {
  // Without O_CREAT: a visit that was forgotten in the meantime does not come back in pieces.
  const file = await fsp.open(visitFile(dir, key), fs.constants.O_WRONLY | fs.constants.O_APPEND).catch(() => null);
  if (!file) return;
  try {
    await file.appendFile(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  } finally {
    await file.close();
  }
}

export async function readVisit(dir: string, cookie: string | undefined): Promise<Visit | null> {
  const key = visitKey(cookie);
  return key ? foldVisit(key, await readLines(visitFile(dir, key))) : null;
}

/** A new visit by somebody the campaign is for. cookie is for their browser, and only there. */
export async function startVisit(
  dir: string,
  about: { campaign: string; preview?: PreviewKind | null },
  now = Date.now(),
): Promise<{ cookie: string; visit: Visit }> {
  const cookie = randomBytes(16).toString("hex");
  const key = visitKey(cookie)!;
  const lines: VisitLine[] = [
    { t: now, s: "NEW_VISITOR", campaign: about.campaign, ...(about.preview && { preview: about.preview }) },
    { t: now, s: "ELIGIBILITY_CHECKED" },
    { t: now, s: "CAMPAIGN_LOCKED" },
  ];
  await fsp.mkdir(folder(dir, "visits"), { recursive: true });
  await fsp.writeFile(visitFile(dir, key), lines.map((line) => `${JSON.stringify(line)}\n`).join(""), { mode: 0o600 });
  return { cookie, visit: foldVisit(key, lines)! };
}

// One change at a time for each visit, so two taps at once cannot both get a code.
const busy = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const turn = (busy.get(key) ?? Promise.resolve()).then(work, work);
  const settled = turn.catch(() => {});
  busy.set(key, settled);
  void settled.then(() => {
    if (busy.get(key) === settled) busy.delete(key);
  });
  return turn;
}

const reread = async (dir: string, visit: Visit) => foldVisit(visit.key, await readLines(visitFile(dir, visit.key))) ?? visit;

/** Moves a visit on, step by step, as far as the table allows. */
export function moveVisit(dir: string, visit: Visit, steps: CampaignState[], now = Date.now()): Promise<Visit> {
  return inTurn(visit.key, async () => {
    let latest = await reread(dir, visit);
    for (const step of steps) {
      if (!canMove(latest.state, step, hasFilm(latest))) break;
      await addLines(dir, visit.key, { t: now, s: step });
      latest = await reread(dir, visit);
    }
    return latest;
  });
}

/** Writes a note down once: "tapped" for each code, the counted ones for the whole visit. Taking the film, and not, each time. */
export function noteVisit(dir: string, visit: Visit, note: VisitNote, now = Date.now()): Promise<Visit> {
  return inTurn(visit.key, async () => {
    const lines = await readLines(visitFile(dir, visit.key));
    const latest = foldVisit(visit.key, lines) ?? visit;
    const often = note === "direct" || note === "back";
    if (!often && (note === "tapped" ? latest.tapped !== null : lines.some((line) => line.n === note))) return latest;
    await addLines(dir, visit.key, { t: now, n: note });
    return reread(dir, visit);
  });
}

/** What the bot needs to answer a code. film is a file in the film folder. */
export type FilmOrder = {
  film: { name: string; width: number; height: number; seconds: number };
  caption: string;
  message: string;
  perPerson: number;
};

/**
 * Gives the visit a new code and throws the one before away. 64 random bits,
 * good once and for a few minutes. Returns the visit unchanged when it has had
 * its share, or when far too many codes are waiting.
 */
export function issueCode(
  dir: string,
  visit: Visit,
  order: FilmOrder,
  limits: { minutes: number; codes: number },
  now = Date.now(),
): Promise<Visit> {
  return inTurn(visit.key, async () => {
    const latest = await reread(dir, visit);
    if (!canMove(latest.state, "CODE_ISSUED", hasFilm(latest)) || latest.codes >= limits.codes) return latest;
    await fsp.mkdir(folder(dir, "codes"), { recursive: true });
    if ((await fsp.readdir(folder(dir, "codes"))).length >= MAX_WAITING) return latest;
    if (latest.code) await fsp.rm(codeFile(dir, latest.code), { force: true });
    const code = randomBytes(8).toString("hex");
    const until = now + limits.minutes * 60_000;
    // Nobody waits for the code of an acted preview.
    if (latest.preview !== "act") {
      const next = `${codeFile(dir, code)}.tmp`;
      await fsp.writeFile(next, JSON.stringify({ visit: visit.key, expiresAt: until, ...order }), { mode: 0o600 });
      await fsp.rename(next, codeFile(dir, code));
    }
    await addLines(dir, visit.key, { t: now, s: "CODE_ISSUED", code, until });
    return reread(dir, visit);
  });
}

/** Whether the bot would still answer this code. It takes the code away when it does, and puts it back when sending fails. */
export const codeWaits = (dir: string, code: string) => fs.existsSync(codeFile(dir, code));

/** Takes back every code that waits, so nothing more is sent. For the off switch. */
export async function dropCodes(dir: string): Promise<void> {
  const codes = folder(dir, "codes");
  for (const name of await fsp.readdir(codes).catch(() => [] as string[])) await fsp.rm(path.join(codes, name), { force: true });
}

/** What the visitor sends us in WhatsApp. */
export const codeMessage = (code: string) => `UNLOCK ${code}`;

/** How an acted preview goes, in milliseconds after the button was tapped. */
const ACT: [number, CampaignState][] = [
  [2000, "CODE_RECEIVED"],
  [2500, "VIDEO_SEND_PENDING"],
  [5500, "VIDEO_SENT"],
  [7500, "VIDEO_DELIVERED"],
];

/** Notices what nobody writes down: a code that ran out or was taken back, and a film that never came. */
export async function catchUp(dir: string, visit: Visit, now = Date.now()): Promise<Visit> {
  if (visit.preview === "act" && visit.tapped !== null) {
    const due = ACT.filter(([after]) => now >= visit.tapped! + after).map(([, state]) => state);
    return moveVisit(dir, visit, due.slice(due.indexOf(visit.state) + 1), now);
  }
  if (visit.state === "CODE_ISSUED" && visit.code) {
    // The bot takes a code away when its message comes, and writes that down right after.
    const gone = visit.preview !== "act" && !codeWaits(dir, visit.code);
    if (now < visit.codeUntil && !gone) return visit;
    await fsp.rm(codeFile(dir, visit.code), { force: true });
    return moveVisit(dir, visit, ["CODE_EXPIRED", "RETRY_AVAILABLE"], now);
  }
  const pending = visit.state === "CODE_RECEIVED" || visit.state === "VIDEO_SEND_PENDING";
  if (pending && now - visit.since > PENDING_MS) {
    return moveVisit(dir, visit, ["VIDEO_DELIVERY_FAILED", "RETRY_AVAILABLE"], now);
  }
  return visit;
}

// ---- the film --------------------------------------------------------------

/** Puts the film where the bot finds it, under a name made from its contents. */
export async function shelveFilm(dir: string, file: string): Promise<string> {
  const data = await fsp.readFile(file);
  const name = `${createHash("sha256").update(data).digest("hex").slice(0, 16)}.mp4`;
  const to = path.join(folder(dir, "film"), name);
  if (!fs.existsSync(to)) {
    await fsp.mkdir(path.dirname(to), { recursive: true });
    const next = `${to}.${randomBytes(4).toString("hex")}.tmp`;
    await fsp.writeFile(next, data);
    await fsp.rename(next, to).catch(async (err) => {
      await fsp.rm(next, { force: true });
      // Fine when another request put the same film there a moment before.
      if (!fs.existsSync(to)) throw err;
    });
  }
  return name;
}

export const filmIsShelved = (dir: string, name: string) => fs.existsSync(path.join(folder(dir, "film"), name));

// ---- the counts ------------------------------------------------------------

/** The steps that are counted, each at most once a visit. Only what really happened. */
export type CampaignStep =
  /** The page was asked for by somebody the campaign is for, and came with the panel. */
  | "eligible"
  /** A new browser came by the link in a shared caption. */
  | "referral"
  /** The panel was on a screen. This and all below belong to one visit. */
  | "shown"
  | "tapped"
  | "issued"
  /** Another code after the button was tapped. */
  | "again"
  | "received"
  | "sent"
  | "delivered"
  /** The film was taken straight from the page. */
  | "direct"
  | "shared"
  | "opened"
  | "made";

const STEP_OF: Partial<Record<CampaignState, CampaignStep>> = {
  CAMPAIGN_LOCKED: "shown",
  CODE_ISSUED: "issued",
  CODE_RECEIVED: "received",
  VIDEO_SENT: "sent",
  VIDEO_DELIVERED: "delivered",
  USER_SHARE_CONFIRMED: "shared",
};

type PastVisit = { t: number; c: string; k: CampaignStep[] };

/** What is left of a visit when it is forgotten. null for previews and broken files. */
function pastVisit(lines: VisitLine[]): PastVisit | null {
  const visit = foldVisit("", lines);
  if (!visit || visit.preview) return null;
  const steps = lines.map((line) => (line.s ? STEP_OF[line.s] : line.n === "back" ? undefined : line.n));
  const tap = lines.findIndex((line) => line.n === "tapped");
  if (tap >= 0 && lines.slice(tap).some((line) => line.s === "CODE_ISSUED")) steps.push("again");
  return { t: visit.began, c: visit.campaign, k: [...new Set(steps.filter((step) => step !== undefined))] };
}

const pastFile = (dir: string) => path.join(dir, "campaign", "past.jsonl");

const keepPast = (dir: string, past: PastVisit) => fsp.appendFile(pastFile(dir), `${JSON.stringify(past)}\n`);

/** Counts something that belongs to no visit. Counting must never get in anybody's way. */
export async function countOne(dir: string, campaign: string, step: "eligible" | "referral", now = Date.now()): Promise<void> {
  await keepPast(dir, { t: now, c: campaign, k: [step] }).catch(() => {});
}

/** Forgets visits after two days, keeping only which steps they reached, and deletes codes that ran out. */
export async function sweepCampaign(dir: string, now = Date.now()): Promise<void> {
  const visits = folder(dir, "visits");
  for (const name of await fsp.readdir(visits).catch(() => [] as string[])) {
    const file = path.join(visits, name);
    const last = (await fsp.stat(file).catch(() => null))?.mtimeMs ?? now;
    if (now - last < VISIT_TTL_MS) continue;
    // Only one of two sweeps at once can make this file, so nobody is counted twice.
    const lock = `${file}.lock`;
    if (name.endsWith(".jsonl")) {
      if (!(await fsp.writeFile(lock, "", { flag: "wx" }).then(() => true, () => false))) continue;
      const past = pastVisit(await readLines(file));
      if (past) await keepPast(dir, past);
    }
    await fsp.rm(file, { force: true });
    await fsp.rm(lock, { force: true });
  }
  const codes = folder(dir, "codes");
  for (const name of await fsp.readdir(codes).catch(() => [] as string[])) {
    const file = path.join(codes, name);
    const until = await fsp.readFile(file, "utf8").then((text) => Number(JSON.parse(text).expiresAt)).catch(() => 0);
    if (!(until > now)) await fsp.rm(file, { force: true });
  }
}

export type CampaignCounts = Record<CampaignStep, number>;

/** How many of the visits that began in this time reached each step. campaign is "name version". */
export async function countVisits(dir: string, campaign: string, since: number, until = Date.now()): Promise<CampaignCounts> {
  const counts: CampaignCounts = {
    eligible: 0, referral: 0,
    shown: 0, tapped: 0, issued: 0, again: 0, received: 0, sent: 0, delivered: 0, direct: 0, shared: 0, opened: 0, made: 0,
  };
  const add = (visit: PastVisit | null) => {
    if (!visit || visit.c !== campaign || visit.t < since || visit.t > until) return;
    for (const step of visit.k) if (step in counts) counts[step]++;
  };
  ((await readLines(pastFile(dir))) as unknown as PastVisit[]).forEach(add);
  for (const name of await fsp.readdir(folder(dir, "visits")).catch(() => [] as string[])) {
    if (name.endsWith(".jsonl")) add(pastVisit(await readLines(path.join(folder(dir, "visits"), name))));
  }
  return counts;
}

// ---- visits from a shared caption ------------------------------------------
//
// Only when switched on. The word behind the link is random and says nothing
// about the person who shared it. Its end is a signature, so made up ones are
// not counted.

const refMac = (secret: string, word: string) =>
  createHmac("sha256", secret).update(`campaign ref ${word}`).digest("hex").slice(0, 6);

export function makeRef(secret: string): string {
  const word = randomBytes(4).toString("hex");
  return word + refMac(secret, word);
}

export function isRef(secret: string, value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{14}$/.test(value) && value.slice(8) === refMac(secret, value.slice(0, 8));
}
