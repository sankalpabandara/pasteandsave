// The campaign in front of the Status compressor: its settings, who is asked to
// take part, and the signed values that remember who is already through.
//
// Settings are read from disk every time. The pages and the API each have their
// own copy of this module, so a value kept in memory would differ between them,
// and the off switch has to work at once.
//
// No relative imports, so the tests can load this file on its own.

import { createHmac, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type CampaignSettings = {
  /** The switch. Off means the page is exactly what it was without a campaign. */
  on: boolean;
  /** Names the campaign in the counts. A new film gets a new name or version. */
  id: string;
  version: number;
  /** Two letter country codes. Everyone else gets the normal page. */
  countries: string[];
  /** When it begins and ends, in milliseconds. null for no limit. */
  from: number | null;
  until: number | null;
  /** A file in the media folder, with a light copy and a picture of the same name in public/film. */
  film: string;
  /** Our page, as it stands in the caption. */
  link: string;
  /** "" for the approved texts in src/content/campaign.ts. */
  caption: string;
  message: string;
  /** Changed words on the page, by language and then by name. */
  words: Record<string, Record<string, string>>;
  /** How long somebody who is through is not asked again. */
  accessDays: number;
  codeMinutes: number;
  /** Codes one visit can ask for, and films one person can get in a day. */
  codesPerVisit: number;
  filmsPerPerson: number;
  /** Films to everybody together in 24 hours. Past it nobody is asked. */
  filmsPerDay: number;
  /** Whether people can go on without sharing. */
  skip: boolean;
  /** Puts a random word behind the link in the caption, to count visits from it. */
  referral: boolean;
};

export const CAMPAIGN_DEFAULTS: CampaignSettings = {
  on: false,
  id: "siripala",
  version: 1,
  countries: ["LK"],
  from: null,
  until: null,
  film: "siripala.mp4",
  link: "https://pasteandsave.com/whatsapp-status-video-compressor",
  caption: "",
  message: "",
  words: {},
  accessDays: 365,
  codeMinutes: 30,
  codesPerVisit: 5,
  filmsPerPerson: 3,
  filmsPerDay: 300,
  skip: true,
  referral: false,
};

/** The numbers an admin can set, with the least and the most. Browsers keep a cookie for 400 days at most. */
export const CAMPAIGN_LIMITS = {
  version: [1, 999],
  accessDays: [1, 400],
  codeMinutes: [5, 120],
  codesPerVisit: [1, 10],
  filmsPerPerson: [1, 5],
  filmsPerDay: [1, 1000],
} as const;

/** Only our own address can go into a caption. */
const OWN_LINK = /^https:\/\/pasteandsave\.com\/[A-Za-z0-9/_-]*$/;

/** Settings that are safe to use, whatever is in the file or was sent. What is missing or wrong gets its default. */
export function cleanCampaign(raw: unknown): CampaignSettings {
  const from = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...CAMPAIGN_DEFAULTS };
  for (const name of ["on", "skip", "referral"] as const) if (typeof from[name] === "boolean") out[name] = from[name];
  for (const name of Object.keys(CAMPAIGN_LIMITS) as (keyof typeof CAMPAIGN_LIMITS)[]) {
    const [least, most] = CAMPAIGN_LIMITS[name];
    const value = Number(from[name]);
    if (from[name] !== undefined && Number.isFinite(value)) out[name] = Math.min(most, Math.max(least, Math.round(value)));
  }
  for (const name of ["from", "until"] as const) {
    if (typeof from[name] === "number" && Number.isFinite(from[name])) out[name] = from[name];
  }
  const text = (value: unknown, most: number) =>
    typeof value === "string" ? value.replace(/\r\n?/g, "\n").slice(0, most).trim() : "";
  out.caption = text(from.caption, 1000);
  out.message = text(from.message, 2000);
  const fits = (value: unknown, pattern: RegExp): value is string => typeof value === "string" && pattern.test(value);
  if (fits(from.id, /^[a-z0-9-]{1,40}$/)) out.id = from.id;
  if (fits(from.film, /^[\w-]{1,60}\.mp4$/)) out.film = from.film;
  if (fits(from.link, OWN_LINK)) out.link = from.link;
  if (Array.isArray(from.countries)) {
    const codes = from.countries.map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
    if (codes.length > 0) out.countries = [...new Set(codes)].slice(0, 30);
  }
  out.words = {};
  if (from.words && typeof from.words === "object") {
    for (const [lang, words] of Object.entries(from.words)) {
      if (!/^[a-z]{2}$/.test(lang) || !words || typeof words !== "object") continue;
      const kept = Object.entries(words)
        .filter(([name]) => /^[a-z]{1,20}$/.test(name))
        .map(([name, value]) => [name, text(value, 800)])
        .filter(([, value]) => value);
      if (kept.length > 0) out.words[lang] = Object.fromEntries(kept);
    }
  }
  return out;
}

/**
 * What is wrong with settings an admin typed, in words for them, or null. Only
 * for saving: a file with something wrong in it still works, with defaults.
 */
export function campaignProblem(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return "Nothing arrived to save.";
  const typed = raw as Record<string, unknown>;
  const clean = cleanCampaign(raw);
  if (typed.link !== clean.link) return "The link has to be a page of https://pasteandsave.com/.";
  if (clean.caption && !clean.caption.includes("{link}")) return "The caption needs {link} in the place where the link goes.";
  const countries = Array.isArray(typed.countries) ? typed.countries : [];
  if (countries.length === 0 || countries.some((c) => !clean.countries.includes(String(c).trim().toUpperCase()))) {
    return "Countries are two letters each, such as LK.";
  }
  if (clean.from !== null && clean.until !== null && clean.until <= clean.from) return "The campaign ends before it begins.";
  if (typed.id !== clean.id) return "The name can have small letters, numbers and hyphens.";
  for (const [name, [least, most]] of Object.entries(CAMPAIGN_LIMITS)) {
    if (typed[name] !== clean[name as keyof typeof CAMPAIGN_LIMITS]) return `One of the numbers is outside ${least} to ${most}.`;
  }
  return null;
}

const settingsFile = () => process.env.CAMPAIGN_FILE || path.join(process.cwd(), "data", "campaign.json");

/** A file that cannot be read is no campaign, and the page works as always. */
export function readCampaign(file = settingsFile()): CampaignSettings {
  try {
    return cleanCampaign(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return { ...CAMPAIGN_DEFAULTS };
  }
}

export function writeCampaign(settings: CampaignSettings, file = settingsFile()): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(settings, null, 2));
  fs.renameSync(next, file);
}

// ---- who is asked ----------------------------------------------------------

export type GateFacts = {
  /** Whether there is a secret to sign with. */
  secret: boolean;
  /** Whether the film is there and is one WhatsApp takes as it is. */
  film: boolean;
  /** Whether our WhatsApp is online and knows the campaign. */
  bot: boolean;
  /** Films sent in the last 24 hours. */
  films: number;
  country: string | null;
  /** Whether this visitor is through already. */
  access: boolean;
};

export type OpenBecause = "off" | "early" | "over" | "secret" | "film" | "bot" | "full" | "country" | "access";

/**
 * Why a visitor gets the compressor straight away, or null when they are asked
 * to take part first. Whenever something is missing or broken on our side the
 * page is open: nobody has to wait for us.
 */
export function openBecause(settings: CampaignSettings, facts: GateFacts, now = Date.now()): OpenBecause | null {
  if (!settings.on) return "off";
  if (settings.from !== null && now < settings.from) return "early";
  if (settings.until !== null && now >= settings.until) return "over";
  if (!facts.secret) return "secret";
  if (!facts.film) return "film";
  if (!facts.bot) return "bot";
  if (facts.films >= settings.filmsPerDay) return "full";
  // An address we cannot place is not asked either.
  if (!facts.country || !settings.countries.includes(facts.country)) return "country";
  return facts.access ? "access" : null;
}

// ---- signed values ---------------------------------------------------------
//
// access:   the cookie of somebody who is through, for as long as the settings say
// pass:     the same for one opened page, so that a campaign switched on in the
//           middle of somebody's work, or a browser without cookies, does no harm
// preview:  the admin's own link to try the campaign, whatever the settings say
//
// None of them says who it belongs to. The kind is signed too, so one cannot be
// used as another.

export type SignedKind = "access" | "pass" | "preview-act" | "preview-live";

const macOf = (secret: string, kind: SignedKind, until: number) =>
  createHmac("sha256", secret).update(`campaign ${kind} ${until}`).digest("base64url");

export function signValue(secret: string, kind: SignedKind, until: number): string {
  return `1.${until.toString(36)}.${macOf(secret, kind, until)}`;
}

export function checkValue(secret: string, kind: SignedKind, value: unknown, now = Date.now()): boolean {
  const match = typeof value === "string" && value.length < 100 ? /^1\.([0-9a-z]{6,12})\.([\w-]{43})$/.exec(value) : null;
  if (!secret || !match) return false;
  const until = parseInt(match[1], 36);
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(macOf(secret, kind, until))) && now < until;
}

/** What values are signed with: a secret of its own, or one made from the admin panel's. */
export function campaignSecret(env: Record<string, string | undefined> = process.env): string {
  if ((env.CAMPAIGN_SECRET ?? "").length >= 16) return env.CAMPAIGN_SECRET!;
  const admin = env.ADMIN_SESSION_SECRET ?? "";
  return admin.length >= 16 ? createHmac("sha256", admin).update("campaign").digest("hex") : "";
}
