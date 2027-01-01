"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { askCampaign } from "@/components/ask-campaign";
import { StickerIcon } from "@/components/StickerIcons";
import StatusVideoMaker from "@/components/StatusVideoMaker";
import { CAMPAIGN_LANGS, CAMPAIGN_LANG_NAMES, type CampaignLang, type CampaignWords } from "@/content/campaign";
import type { CampaignAnswer } from "@/lib/campaign";
import type { PreviewKind } from "@/lib/campaign-store";

// The campaign's panel, in the place of the Status compressor. The visitor gets
// our film on WhatsApp, shares it, comes back and goes on, or goes on without
// sharing, and then the compressor opens right here.
//
// Where the visit is, is kept on the server (src/lib/campaign-store.ts). This
// only shows it. Whatever goes wrong, the way on without sharing stays.

export type StatusCampaignProps = {
  words: Record<CampaignLang, CampaignWords>;
  lang: CampaignLang;
  /** The caption that comes with the film, to copy. */
  caption: string;
  /** Whether going on without sharing is offered. */
  skip: boolean;
  /** src is a light copy to watch here. about says how long and how heavy the one on WhatsApp is. */
  film: { src: string; cover: string; about: string | null };
  /** The admin's link to try it out. */
  preview: { token: string; kind: PreviewKind } | null;
};

const CARD = "glass glass-hairline scroll-mt-24 rounded-2xl p-5 sm:p-6";
const PRIMARY =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-center text-base font-semibold text-balance text-white transition-colors hover:bg-violet-700 disabled:opacity-60";
const SECONDARY =
  "flex min-h-11 w-full items-center justify-center rounded-xl border border-black/15 px-4 py-2 text-center text-sm font-semibold text-balance text-neutral-800 transition-colors hover:bg-black/5 disabled:opacity-60 dark:border-white/20 dark:text-neutral-100 dark:hover:bg-white/10";
const SMALL = "text-sm text-neutral-600 dark:text-neutral-400";

// The site's own font has no Sinhala or Tamil letters. These are the ones phones and computers come with.
const LETTERS =
  'var(--font-geist-sans), "Noto Sans Sinhala", "Sinhala Sangam MN", "Noto Sans Tamil", "Tamil Sangam MN", "Nirmala UI", system-ui, sans-serif';

const PREVIEW_NOTES: Record<PreviewKind, string> = {
  act: "Preview. Nothing is sent, the steps move on by themselves.",
  live: "Preview. The WhatsApp messages are real, and this visit is not counted.",
};

/** Shows something from its beginning when that is out of sight, or under the page's header. */
function showTop(element: HTMLElement) {
  const { top, bottom } = element.getBoundingClientRect();
  if (top < 80 && bottom > 0) element.scrollIntoView({ block: "start" });
}

/** Kept for the page itself, so it comes back in the same language. */
const rememberLang = (lang: CampaignLang) => {
  document.cookie = `pas-campaign-lang=${lang}; path=/; max-age=172800; samesite=lax`;
};

type View = "start" | "waiting" | "sending" | "sent" | "limit" | "offline";

function viewOf(now: CampaignAnswer | null, away: boolean): View {
  if (!now) return "start";
  if (now.state === "CODE_RECEIVED" || now.state === "VIDEO_SEND_PENDING") return "sending";
  if (away) return "waiting";
  if (now.film) return "sent";
  if (now.why === "limit") return "limit";
  return now.online ? "start" : "offline";
}

const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-5 shrink-0" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
  </svg>
);

/** False when this browser does not let a page copy. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The browsers inside Facebook and Instagram may only know the older way.
    const field = document.createElement("textarea");
    field.value = text;
    field.style.cssText = "position:fixed;opacity:0";
    document.body.append(field);
    field.select();
    try {
      return document.execCommand("copy");
    } finally {
      field.remove();
    }
  }
}

function Copy({ text, label, done, className }: { text: string; label: string; done: string; className: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button type="button" className={className} onClick={() => void copyText(text).then(setCopied)}>
      <span aria-live="polite">{copied ? done : label}</span>
    </button>
  );
}

/** The film's first picture, and the film itself in its place once it is tapped. Nothing is loaded before that. */
function Film({
  film,
  words,
  watching,
  onWatch,
}: {
  film: StatusCampaignProps["film"];
  words: CampaignWords;
  watching: boolean;
  onWatch: () => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  // The button is gone then, and the player has its own.
  useEffect(() => {
    if (watching) player.current?.focus();
  }, [watching]);

  return (
    <div className={watching ? "mx-auto w-full max-w-64" : "relative sm:row-span-2"}>
      <video
        ref={player}
        poster={film.cover}
        preload="none"
        playsInline
        controls={watching}
        aria-label={words.filmLabel}
        className="aspect-[9/16] w-full rounded-xl bg-black object-cover"
      />
      {!watching && (
        <button
          type="button"
          onClick={() => {
            // Right in the tap, or an iPhone does not play the sound.
            if (player.current) {
              player.current.src = film.src;
              void player.current.play().catch(() => {});
            }
            onWatch();
          }}
          aria-label={words.watch}
          className="absolute inset-0 flex items-end rounded-xl p-2 text-white"
        >
          <span className="grid size-10 place-items-center rounded-full bg-black/65">
            <StickerIcon name="play" className="size-6" />
          </span>
        </button>
      )}
    </div>
  );
}

function Panel({
  words: allWords,
  lang,
  caption,
  skip: offered,
  film,
  preview,
  onLang,
  onOpen,
}: StatusCampaignProps & { onLang: (lang: CampaignLang) => void; onOpen: (pass: string, shared: boolean) => void }) {
  const words = allWords[lang];
  const [now, setNow] = useState<CampaignAnswer | null>(null);
  // The state the visit was in when the visitor left for WhatsApp.
  const [leftAt, setLeftAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<"lost" | "wait" | null>(null);
  // Why there is a new code without the visitor asking for one.
  const [again, setAgain] = useState<"failed" | "expired" | null>(null);
  const [watching, setWatching] = useState(false);

  const card = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const beginning = useRef<Promise<CampaignAnswer | null> | null>(null);
  // Answers can overtake each other. An older one never replaces a newer one.
  const turns = useRef({ asked: 0, shown: 0 });
  const answeredAt = useRef(0);
  const missed = useRef(false);

  const away = now !== null && (leftAt === now.since || (now.state === "CODE_ISSUED" && now.tapped));
  const view = viewOf(now, away);

  /** Asks the server, shows what it says, and opens the compressor when the visitor is through. */
  async function ask(said?: { do: string }): Promise<CampaignAnswer | null> {
    const turn = ++turns.current.asked;
    try {
      const response = await askCampaign(said && { ...said, preview: preview?.token });
      if (response.status === 404) {
        // The visit is gone. Begin again, unless this browser keeps no cookies at all.
        const second = missed.current;
        missed.current = true;
        return ask({ do: second ? "skip" : "show" });
      }
      if (response.status === 429) {
        setTrouble("wait");
        return null;
      }
      // 409: what the visitor said cannot be true yet. The answer says where they are.
      if (!response.ok && response.status !== 409) throw new Error(String(response.status));
      const answer = (await response.json()) as CampaignAnswer;
      setTrouble(null);
      if (answer.pass !== undefined) {
        onOpen(answer.pass, answer.state === "ACCESS_UNLOCKED");
        return null;
      }
      if (turn < turns.current.shown) return answer;
      turns.current.shown = turn;
      answeredAt.current = Date.now();
      setNow(answer);
      return answer;
    } catch {
      setTrouble("lost");
      return null;
    }
  }

  const begin = () => (beginning.current ??= ask({ do: navigator.cookieEnabled ? "show" : "skip" }));
  useEffect(() => {
    void begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the panel appears
  }, []);

  /** Something the visitor does with a button. */
  async function press(what: "shared" | "skip" | "again") {
    setBusy(true);
    await ask({ do: what });
    setBusy(false);
  }

  /** The tap that opens WhatsApp. Phones only do that for a real link, so the code is ready before it. */
  async function leave(event: MouseEvent) {
    setAgain(null);
    let chat = now;
    // An acted preview has nobody to write to.
    if (preview?.kind === "act") event.preventDefault();
    else if (!now?.ask || Date.now() - answeredAt.current > now.ask.left - 30_000) {
      // Not ready yet, or it ran out while the page was open.
      event.preventDefault();
      setBusy(true);
      if (!now && !(await begin())) beginning.current = null;
      chat = now ? await ask({ do: "again" }) : await begin();
      setBusy(false);
      if (!chat?.ask) return;
      window.location.assign(chat.ask.chat);
    }
    if (!chat) return;
    setLeftAt(chat.since);
    void ask({ do: "tapped" });
  }

  // At once when the visitor is back: from WhatsApp, or from another tab where
  // they went on in the meantime.
  useEffect(() => {
    const back = () => {
      if (!document.hidden && turns.current.shown > 0) void ask();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pageshow", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pageshow", back);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask is the same whenever it is made
  }, []);

  // While a film is on its way the page looks after it, often at first. Not
  // while the page is out of sight.
  const soon = view === "waiting" || view === "sending";
  const looking = soon || now?.state === "VIDEO_SENT";
  useEffect(() => {
    if (!looking) return;
    const often = Date.now() + (soon ? 180_000 : 30_000);
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      if (!over) timer = setTimeout(look, Date.now() < often ? 2500 : 10_000);
    };
    const look = async () => {
      if (!document.hidden) await ask();
      next();
    };
    next();
    return () => {
      over = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ask is the same whenever it is made
  }, [looking, soon]);

  // A code that ran out, or whose film never came: here is the next one.
  const renew = now?.state === "RETRY_AVAILABLE" && !now.ask && !now.film && now.why !== "limit";
  useEffect(() => {
    if (!renew) return;
    // Somebody who never tapped the button needs no word about its code.
    const why = now?.why ? "failed" : now?.tapped ? "expired" : null;
    void ask({ do: "again" }).then(() => setAgain(why));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time a code is used up
  }, [renew]);

  // What comes next begins at the top of the card, which can be out of sight by now.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view || !card.current) return;
    shown.current = view;
    showTop(card.current);
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [view]);

  const notice = again ?? (now?.state === "RETRY_AVAILABLE" && now.why === "failed" ? "failed" : null);
  // Just above the buttons, where the visitor is looking.
  const said = trouble ?? (view === "start" ? notice : null);
  const alert = said && (
    <p role="alert" className={`font-medium ${trouble ? "text-red-700 dark:text-red-300" : "text-neutral-900 dark:text-white"}`}>
      {words[said]}
    </p>
  );
  const at = view === "start" || view === "offline" ? 0 : view === "sent" ? 2 : 1;
  const link = (label: string, className: string, icon: boolean): ReactNode => {
    const inside = (
      <>
        {icon && <WhatsAppIcon />}
        {busy ? words.preparing : label}
      </>
    );
    return now?.ask ? (
      <a className={className} href={now.ask.chat} target="_blank" rel="noopener noreferrer" onClick={(e) => void leave(e)}>
        {inside}
      </a>
    ) : (
      <button type="button" className={className} disabled={busy} onClick={(e) => void leave(e)}>
        {inside}
      </button>
    );
  };
  const skip = (label: string, className = SECONDARY) =>
    (now?.skip ?? offered) && (
      <button type="button" className={className} disabled={busy} onClick={() => void press("skip")}>
        {label}
      </button>
    );
  /** The same while a film is on its way. The button to go for when our WhatsApp is not there. */
  const onward = (label: string) => skip(label, now?.online ? SECONDARY : PRIMARY);

  return (
    <div ref={card} className={CARD}>
      <div role="group" aria-label="Language" className="-mt-4 -me-2 mb-1 flex justify-end gap-1">
        {CAMPAIGN_LANGS.map((code) => (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={code === lang}
            onClick={() => onLang(code)}
            className={`min-h-11 px-2 text-sm ${code === lang ? "font-semibold text-neutral-900 underline decoration-violet-600 decoration-2 underline-offset-4 dark:text-white" : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"}`}
          >
            {CAMPAIGN_LANG_NAMES[code]}
          </button>
        ))}
      </div>

      <ol className="grid grid-cols-4 gap-2 text-center text-xs leading-snug text-neutral-600 dark:text-neutral-400">
        {words.steps.map((label, i) => (
          <li key={label} aria-current={i === at ? "step" : undefined} className={i === at ? "text-neutral-900 dark:text-white" : undefined}>
            <span
              className={`mx-auto mb-1 grid size-6 place-items-center rounded-full ${i === at ? "bg-violet-600 text-white" : "border border-black/15 dark:border-white/20"}`}
            >
              {i < at ? <StickerIcon name="check" className="size-4" /> : i + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      <div
        className={`mt-4 grid gap-4 sm:mt-5 ${view === "start" && !watching ? "grid-cols-[6rem_1fr] items-center sm:grid-cols-[11rem_1fr] sm:items-start sm:gap-x-6" : ""}`}
      >
        {view === "start" && <Film film={film} words={words} watching={watching} onWatch={() => setWatching(true)} />}

        <div role="status">
          <h2
            ref={title}
            tabIndex={-1}
            className={`text-neutral-900 outline-none dark:text-white ${view === "limit" || view === "offline" ? "font-medium" : "text-lg font-bold text-balance sm:text-xl"}`}
          >
            {
              {
                start: words.headline,
                waiting: words.sendTitle,
                sending: words.sending,
                sent: words.sent,
                limit: words.tooMany,
                offline: words.offline,
              }[view]
            }
          </h2>
          {view === "start" && (
            <p className={`mt-2 ${SMALL}`}>
              {words.filmLabel}
              {film.about && ` (${film.about})`}
            </p>
          )}
          {view === "waiting" && <p className="mt-2 text-neutral-700 dark:text-neutral-300">{words.sendBody}</p>}
          {view === "sending" && (
            <p className="mt-2 flex items-center gap-3 text-neutral-700 dark:text-neutral-300">
              <span
                aria-hidden="true"
                className="size-5 shrink-0 rounded-full border-2 border-violet-600 border-t-transparent motion-safe:animate-spin"
              />
              {words.received}
            </p>
          )}
          {view === "sent" && (
            <>
              {now?.film === "delivered" && <p className="mt-2 text-neutral-700 dark:text-neutral-300">{words.delivered}</p>}
              <p className="mt-2 font-medium text-neutral-900 dark:text-white">{words.next}</p>
            </>
          )}
          {(view === "waiting" || view === "sending") && !now?.online && (
            <p className="mt-2 font-medium text-neutral-900 dark:text-white">{words.offline}</p>
          )}
        </div>

        <div className={`grid gap-3 ${view === "start" && !watching ? "col-span-2 sm:col-span-1 sm:col-start-2" : ""}`}>
          {view === "start" && (
            <>
              {words.body.split("\n\n").map((text) => (
                <p key={text} className="text-neutral-700 dark:text-neutral-300">
                  {text}
                </p>
              ))}
              {alert}
              {link(words.get, PRIMARY, true)}
              <p className={SMALL}>{words.how}</p>
              {skip(words.skip)}
              <p className={SMALL}>
                {words.number}{" "}
                <a href="/privacy" target="_blank" className="underline underline-offset-2">
                  {words.privacy}
                </a>
              </p>
            </>
          )}

          {view !== "start" && view !== "sent" && alert}

          {view === "waiting" && (
            <>
              {now?.online && link(words.openAgain, PRIMARY, true)}
              {now?.ask && (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 text-sm text-neutral-800 marker:content-none dark:text-neutral-200 [&::-webkit-details-marker]:hidden">
                    {words.notOpen}
                    <StickerIcon name="more" className="size-5 shrink-0 group-open:rotate-180" />
                  </summary>
                  <p className="text-sm text-neutral-700 dark:text-neutral-300">{words.notOpenBody}</p>
                  <dl className="mt-1 pb-2">
                    {[
                      [words.message, now.ask.message],
                      [words.ourNumber, now.ask.number],
                    ].map(([name, text]) => (
                      <div key={name} className="flex items-center justify-between gap-3 py-1">
                        <div className="min-w-0">
                          <dt className={SMALL}>{name}</dt>
                          <dd translate="no" className="font-medium break-all text-neutral-900 dark:text-white">
                            {text}
                          </dd>
                        </div>
                        <Copy text={text} label={words.copy} done={words.copied} className={`${SECONDARY} w-auto! shrink-0`} />
                      </div>
                    ))}
                  </dl>
                </details>
              )}
              {now?.film && (
                <button type="button" className={SECONDARY} disabled={busy} onClick={() => void press("shared")}>
                  {words.confirm}
                </button>
              )}
              {onward(now?.film ? words.skipAfter : words.skip)}
            </>
          )}

          {view === "sending" && onward(words.skip)}

          {view === "sent" && (
            <>
              <ol className="list-decimal space-y-1 ps-5 text-sm text-neutral-700 dark:text-neutral-300">
                {words.postSteps.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ol>
              <Copy text={caption} label={words.copyCaption} done={words.copied} className={SECONDARY} />
              {alert}
              <button type="button" className={PRIMARY} disabled={busy} onClick={() => void press("shared")}>
                {words.confirm}
              </button>
              {skip(words.skipAfter)}
              {now?.why && (
                <p role="alert" className="text-sm text-neutral-800 dark:text-neutral-200">
                  {now.why === "limit" ? words.tooMany : words.failed}
                </p>
              )}
              {now?.state === "CODE_ISSUED"
                ? link(words.get, SECONDARY, false)
                : now?.online &&
                  now.why !== "limit" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void press("again")}
                      className="min-h-11 text-sm text-neutral-700 underline underline-offset-2 disabled:opacity-60 dark:text-neutral-300"
                    >
                      {words.resend}
                    </button>
                  )}
            </>
          )}

          {(view === "limit" || view === "offline") && skip(view === "limit" ? words.skipAfter : words.skip, PRIMARY)}
        </div>
      </div>
    </div>
  );
}

/** The panel, and the compressor in its place once the visitor is through. */
export default function StatusCampaign(props: StatusCampaignProps) {
  const [lang, setLang] = useState(props.lang);
  const [opened, setOpened] = useState<{ pass: string; shared: boolean } | null>(null);
  const tool = useRef<HTMLDivElement>(null);

  // The button that was tapped is gone, so what took its place gets the focus.
  useEffect(() => {
    if (!opened || !tool.current) return;
    tool.current.focus({ preventScroll: true });
    showTop(tool.current);
  }, [opened]);

  if (!opened) {
    return (
      <div lang={lang} style={{ fontFamily: LETTERS }} className="mx-auto max-w-3xl px-4">
        {props.preview && (
          <p lang="en" className="mb-3 text-center text-sm font-medium text-neutral-800 dark:text-neutral-200">
            {PREVIEW_NOTES[props.preview.kind]}
          </p>
        )}
        <Panel
          {...props}
          lang={lang}
          onLang={(next) => {
            setLang(next);
            rememberLang(next);
          }}
          onOpen={(pass, shared) => setOpened({ pass, shared })}
        />
      </div>
    );
  }
  return (
    <div ref={tool} tabIndex={-1} className="scroll-mt-24 outline-none">
      <p
        role="status"
        lang={lang}
        style={{ fontFamily: LETTERS }}
        className="mx-auto mb-4 max-w-xl px-4 text-center leading-relaxed font-medium text-balance text-neutral-900 dark:text-white"
      >
        {props.words[lang][opened.shared ? "done" : "open"]}
      </p>
      <StatusVideoMaker pass={opened.pass} count />
    </div>
  );
}

/** Counts a visit that came by the link in a shared caption. Shows nothing. */
export function CampaignVisitor({ word }: { word: string }) {
  useEffect(() => {
    void askCampaign({ do: "ref", r: word }).catch(() => {});
  }, [word]);
  return null;
}
