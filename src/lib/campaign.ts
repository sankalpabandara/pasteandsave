// Puts the campaign's rules, its records and the rest of the site together: who
// gets the Status compressor straight away, what a visitor's page needs to know
// next, and the cookies.

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  CAMPAIGN_LANGS,
  CAMPAIGN_WORDS,
  FILM_CAPTION,
  FILM_MESSAGE,
  type CampaignLang,
  type CampaignWords,
} from "@/content/campaign";
import {
  campaignSecret,
  checkValue,
  openBecause,
  readCampaign,
  signValue,
  type CampaignSettings,
  type OpenBecause,
} from "@/lib/campaign-rules";
import {
  codeMessage,
  codeWaits,
  countOne,
  filmIsShelved,
  issueCode,
  makeRef,
  shelveFilm,
  sweepCampaign,
  type CampaignState,
  type FilmProof,
  type PreviewKind,
  type Visit,
} from "@/lib/campaign-store";
import { checkClip } from "@/lib/clip-check";
import { countryOf } from "@/lib/geoip";
import { clientIp } from "@/lib/rate-limit";
import { STATUS_CLIP_RULES } from "@/lib/status-clip";
import { readBotStatus, stickerStoreDir } from "@/lib/sticker-codes";

/** Somebody who is through. Signed, and good for a year unless the settings say otherwise. */
export const ACCESS_COOKIE = "pas-status";
/** One visit to the campaign, for two days. */
export const VISIT_COOKIE = "pas-campaign";
/** The language chosen in the panel. The page sets it itself (src/components/StatusCampaign.tsx). */
const LANG_COOKIE = "pas-campaign-lang";
/** An opened page stays usable this long, whatever happens to the campaign or the cookies. */
const PASS_MS = 12 * 60 * 60 * 1000;
const PREVIEW_MS = 24 * 60 * 60 * 1000;

/** A request, as both a page and an API route have it. */
export type Asker = {
  headers: Pick<Headers, "get">;
  cookies: { get(name: string): { value: string } | undefined };
};

export type CampaignFilm = { name: string; width: number; height: number; seconds: number; bytes: number };

// A film is three files under one name, and they come with the site: the one we
// send in media, and in public/film a light copy and its picture, to watch on
// the page. Browsers keep those for a year, so a changed film needs a new name.
const ours = (...at: string[]) => path.join(/* turbopackIgnore: true */ process.cwd(), ...at);
const filmFile = (name: string) => ours("media", name);
const filmToWatch = (name: string) => ({ src: `/film/${name}`, cover: `/film/${name.replace(/mp4$/, "jpg")}` });

/** The films an admin can choose from. */
export function campaignFilms(): string[] {
  try {
    return fs.readdirSync(ours("media")).filter((name) => {
      const { src, cover } = filmToWatch(name);
      return /^[\w-]{1,60}\.mp4$/.test(name) && [src, cover].every((at) => fs.existsSync(ours("public", at)));
    });
  } catch {
    return [];
  }
}

let film: { from: string; value: Promise<CampaignFilm | null> } | null = null;

async function loadFilm(file: string, bytes: number): Promise<CampaignFilm | null> {
  const clip = await checkClip(file, STATUS_CLIP_RULES);
  return clip && { ...clip, name: await shelveFilm(stickerStoreDir(), file), bytes };
}

/** The film, checked like every clip and put where the bot finds it. null when there is none WhatsApp would take as it is. */
export async function campaignFilm(name: string): Promise<CampaignFilm | null> {
  const file = filmFile(name);
  const stat = await fsp.stat(file).catch(() => null);
  if (!stat) return null;
  const from = `${file} ${stat.size} ${stat.mtimeMs}`;
  if (film?.from !== from) film = { from, value: loadFilm(file, stat.size) };
  try {
    const ready = await film.value;
    if (ready && !filmIsShelved(stickerStoreDir(), ready.name)) await shelveFilm(stickerStoreDir(), file);
    return ready;
  } catch (err) {
    // Tried again next time: a full disk, say, does not stay full.
    film = null;
    console.error(`[campaign] the film is not usable: ${err instanceof Error ? err.message : "error"}`);
    return null;
  }
}

let lastSweep = 0;

/** Forgets old visits now and then. */
function sweepSometimes(now: number): void {
  if (now - lastSweep < 10 * 60_000) return;
  lastSweep = now;
  void sweepCampaign(stickerStoreDir(), now).catch(() => {});
}

export type Gate = {
  settings: CampaignSettings;
  /** Why this visitor gets the compressor straight away. null: the campaign comes first. */
  because: OpenBecause | null;
};

/** What works on our side, whoever asks. */
async function ourSide(settings: CampaignSettings) {
  const bot = readBotStatus();
  return {
    secret: campaignSecret() !== "",
    film: (await campaignFilm(settings.film)) !== null,
    /** Whether our WhatsApp is there and knows the campaign. */
    bot: bot?.campaign === true,
    /** Films sent in the last 24 hours. */
    films: bot?.films ?? 0,
  };
}

/** How the campaign stands right now for a new visitor it is for. */
export async function campaignStanding(settings: CampaignSettings, now = Date.now()) {
  const side = await ourSide(settings);
  return { ...side, because: openBecause(settings, { ...side, country: settings.countries[0], access: false }, now) };
}

export async function campaignGate(asker: Asker, now = Date.now()): Promise<Gate> {
  const settings = readCampaign();
  // Also after the campaign: nothing about a visit is kept longer than promised.
  sweepSometimes(now);
  if (!settings.on) return { settings, because: "off" };
  const facts = {
    ...(await ourSide(settings)),
    country: countryOf(clientIp(asker)),
    access: checkValue(campaignSecret(), "access", asker.cookies.get(ACCESS_COOKIE)?.value, now),
  };
  return { settings, because: openBecause(settings, facts, now) };
}

/** Lets one opened page use the compressor to the end. "" without a secret, and then there is no campaign either. */
export function newPass(now = Date.now()): string {
  const secret = campaignSecret();
  return secret && signValue(secret, "pass", now + PASS_MS);
}

/** Whether a finished video may be sent to our WhatsApp: the same rule as for the page, on the server. */
export async function mayUseCompressor(asker: Asker, pass: string | null): Promise<boolean> {
  return checkValue(campaignSecret(), "pass", pass) || (await campaignGate(asker)).because !== null;
}

/** The value of the cookie that says somebody is through. */
export const newAccess = (settings: CampaignSettings, now = Date.now()) =>
  signValue(campaignSecret(), "access", now + settings.accessDays * 86_400_000);

/** The admin's links to try the campaign. They work for a day, on any device and from any country. */
export const previewToken = (kind: PreviewKind, now = Date.now()) => {
  const secret = campaignSecret();
  return secret && `${kind}-${signValue(secret, `preview-${kind}`, now + PREVIEW_MS)}`;
};

export function previewKind(token: unknown): PreviewKind | null {
  if (typeof token !== "string") return null;
  const kind = (["act", "live"] as const).find((k) => token.startsWith(`${k}-`));
  return kind && checkValue(campaignSecret(), `preview-${kind}`, token.slice(kind.length + 1)) ? kind : null;
}

/** What a campaign is counted under. */
export const campaignName = (settings: CampaignSettings) => `${settings.id} ${settings.version}`;

/** The words on the page, with the admin's changes. */
export function campaignWords(settings: CampaignSettings): Record<CampaignLang, CampaignWords> {
  // A changed text is used as it is, whichever way the film is shared.
  const words = (lang: CampaignLang) => ({
    ...CAMPAIGN_WORDS[lang],
    ...settings.words[lang],
    ...(settings.words[lang]?.body && { directBody: "" }),
  });
  return { en: words("en"), si: words("si"), ta: words("ta") };
}

/** The caption as people get it. ref is the word behind the link, when visits from it are counted. */
export function filmCaption(settings: CampaignSettings, ref = ""): string {
  return (settings.caption || FILM_CAPTION).replaceAll("{link}", ref ? `${settings.link}?r=${ref}` : settings.link);
}

/** The language the page begins in: the one chosen before, or English. */
function panelLang(asker: Asker): CampaignLang {
  const chosen = asker.cookies.get(LANG_COOKIE)?.value;
  return CAMPAIGN_LANGS.includes(chosen as CampaignLang) ? (chosen as CampaignLang) : "en";
}

/** Whether our number can send the film to somebody new right now. Nobody has to be there for an acted preview. */
function numberSends(settings: CampaignSettings, acted: boolean): boolean {
  const bot = readBotStatus();
  return settings.chat && (acted || (bot?.campaign === true && (bot.films ?? 0) < settings.filmsPerDay));
}

/** Everything the panel shows, for a visitor the campaign is for or for the admin trying it out. */
export async function campaignPanel(
  asker: Asker,
  settings: CampaignSettings,
  preview: { token: string; kind: PreviewKind } | null,
) {
  if (!preview) await countOne(stickerStoreDir(), campaignName(settings), "eligible");
  const clip = await campaignFilm(settings.film);
  const seconds = Math.round(clip?.seconds ?? 0);
  return {
    words: campaignWords(settings),
    lang: panelLang(asker),
    caption: filmCaption(settings),
    way: numberSends(settings, preview?.kind === "act") ? ("chat" as const) : ("direct" as const),
    film: {
      ...filmToWatch(settings.film),
      about: clip && `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}, ${Math.round(clip.bytes / 1_000_000)} MB`,
    },
    preview,
  };
}

/** A new code for this visit, or the visit as it was when it cannot have one. */
export async function giveCode(visit: Visit, settings: CampaignSettings): Promise<Visit> {
  const clip = await campaignFilm(settings.film);
  if (!clip) return visit;
  return issueCode(
    stickerStoreDir(),
    visit,
    {
      film: { name: clip.name, width: clip.width, height: clip.height, seconds: clip.seconds },
      caption: filmCaption(settings, settings.referral ? makeRef(campaignSecret()) : ""),
      message: settings.message || FILM_MESSAGE,
      // Whoever tries the campaign out needs it more often.
      perPerson: visit.preview ? 20 : settings.filmsPerPerson,
    },
    { minutes: settings.codeMinutes, codes: settings.codesPerVisit },
  );
}

/** What the visitor's page is told. */
export type CampaignAnswer = {
  state: CampaignState;
  /** When it got there, to tell one from the next. */
  since: number;
  film: FilmProof;
  why: string | null;
  /** Whether the button for the present code was tapped. */
  tapped: boolean;
  /**
   * The message to send us, our number and the chat with both, and for how many
   * milliseconds more it works: a phone's own clock can be wrong. null while no
   * code is waiting.
   */
  ask: { message: string; number: string; chat: string; left: number } | null;
  /**
   * How the film gets to the visitor. chat: our number sends it. direct: they
   * share it straight from the page, while our WhatsApp is away or has sent them
   * enough of them.
   */
  way: "chat" | "direct";
  /** Whether they took it straight from the page, and did not come back without sharing. */
  taken: boolean;
  /** "I've shared it" came sooner than anybody can post a film. */
  early?: true;
  /** Only for somebody who is through: opens the compressor. */
  pass?: string;
};

export function answerFor(visit: Visit, settings: CampaignSettings): CampaignAnswer {
  const acted = visit.preview === "act";
  const bot = readBotStatus();
  const waiting =
    visit.state === "CODE_ISSUED" ||
    (visit.state === "RETRY_AVAILABLE" && visit.code !== null && codeWaits(stickerStoreDir(), visit.code));
  const number = acted ? "94000000000" : bot?.number;
  const message = visit.code ? codeMessage(visit.code) : "";
  const left = visit.codeUntil - Date.now();
  const ask =
    waiting && message && number && left > 0
      ? { message, number: `+${number}`, chat: `https://wa.me/${number}?text=${encodeURIComponent(message)}`, left }
      : null;

  // While a film is on its way, a short gap in our connection is no reason to change the plan.
  const sending = visit.state === "CODE_RECEIVED" || visit.state === "VIDEO_SEND_PENDING";
  const there = settings.chat && (acted || bot?.campaign === true || (sending && Date.now() - visit.since < 20_000));
  const another = numberSends(settings, acted) && visit.why !== "limit" && visit.codes < settings.codesPerVisit;
  return {
    state: visit.state,
    since: visit.since,
    film: visit.film,
    why: visit.why,
    tapped: visit.tapped !== null,
    ask,
    way: there && (sending || ask !== null || another) ? "chat" : "direct",
    taken: visit.direct !== null,
  };
}
