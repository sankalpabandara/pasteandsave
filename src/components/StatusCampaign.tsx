"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { askCampaign } from "@/components/ask-campaign";
import { StickerIcon } from "@/components/StickerIcons";
import StatusVideoMaker from "@/components/StatusVideoMaker";
import { FILM_NAME, useShareFilm } from "@/components/use-share-film";
import { CAMPAIGN_LANGS, CAMPAIGN_LANG_NAMES, type CampaignLang, type CampaignWords } from "@/content/campaign";
import type { CampaignAnswer } from "@/lib/campaign";
import type { PreviewKind } from "@/lib/campaign-store";
import { whatsAppWith } from "@/lib/share-kind";

// The Status compressor, locked. The visitor puts our film on their Status, and
// then the compressor opens right here. The film comes from our WhatsApp number,
// or straight from this page while that number does not send it.
//
// Where the visit is, is kept on the server (src/lib/campaign-store.ts), and
// only the server opens the lock. This shows where it is. There is no button
// around it, so there must always be a way through it that works.

export type StatusCampaignProps = {
  words: Record<CampaignLang, CampaignWords>;
  lang: CampaignLang;
  /** The caption that comes with the film, to copy. */
  caption: string;
  /** How the film gets to the visitor, until the server has said more. */
  way: CampaignAnswer["way"];
  /** src is a light copy to watch and share here. about says how long it is. */
  film: { src: string; cover: string; about: string | null };
  /** The admin's link to try it out. */
  preview: { token: string; kind: PreviewKind } | null;
};

const PRIMARY =
  "flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-center text-lg font-semibold text-balance text-white transition-colors hover:bg-violet-700 disabled:opacity-60";
const SECONDARY =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-black/20 px-4 py-2 text-center font-semibold text-balance text-neutral-800 transition-colors hover:bg-black/5 disabled:opacity-60 dark:border-white/25 dark:text-neutral-100 dark:hover:bg-white/10";
const SUMMARY =
  "flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 text-neutral-800 marker:content-none dark:text-neutral-200 [&::-webkit-details-marker]:hidden";
const QUIET = "min-h-11 text-neutral-700 underline underline-offset-2 disabled:opacity-60 dark:text-neutral-300";
const HEADING = "mx-auto max-w-3xl text-xl font-bold text-balance text-neutral-900 sm:text-2xl dark:text-white";
const TEXT = "mx-auto max-w-2xl leading-relaxed text-balance text-neutral-800 sm:text-lg dark:text-neutral-200";
const SMALL = "mx-auto max-w-xl text-sm text-balance text-neutral-600 dark:text-neutral-400";

// The site's own font has no Sinhala or Tamil letters. These are the ones phones and computers come with.
const LETTERS =
  'var(--font-geist-sans), "Noto Sans Sinhala", "Sinhala Sangam MN", "Noto Sans Tamil", "Tamil Sangam MN", "Nirmala UI", system-ui, sans-serif';

const PREVIEW_NOTES: Record<PreviewKind, string> = {
  act: "Preview. Nothing is sent, the steps move on by themselves.",
  live: "Preview. What you send is real, and this visit is not counted.",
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

/** waiting, sending and sent: our number sends the film. taken: the visitor took it from the page. */
type View = "start" | "waiting" | "sending" | "sent" | "taken";

function viewOf(now: CampaignAnswer | null, away: boolean): View {
  if (!now) return "start";
  if (now.way === "chat") {
    if (now.state === "CODE_RECEIVED" || now.state === "VIDEO_SEND_PENDING") return "sending";
    if (away) return "waiting";
  }
  if (now.film) return "sent";
  return now.taken ? "taken" : "start";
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

/** The way to the compressor. What is done has a tick, and what the page waits for turns. */
function Steps({ at, lines }: { at: number; lines: string[] }) {
  return (
    <ol className="mx-auto grid w-fit gap-3 py-1 text-left sm:text-lg">
      {lines.map((text, i) => (
        <li
          key={i}
          aria-current={i === at ? "step" : undefined}
          className={`flex items-center gap-3 ${i > at ? "text-neutral-600 dark:text-neutral-400" : "font-medium text-neutral-900 dark:text-white"}`}
        >
          {i === at && i < 2 ? (
            <span
              aria-hidden="true"
              className="size-7 shrink-0 rounded-full border-2 border-violet-600 border-t-transparent motion-safe:animate-spin"
            />
          ) : (
            <span
              aria-hidden="true"
              className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${i < at ? "bg-violet-600 text-white" : "border-2 border-current"}`}
            >
              {i < at ? <StickerIcon name="check" className="size-5" /> : i + 1}
            </span>
          )}
          {text}
        </li>
      ))}
    </ol>
  );
}

/** The film's first picture, and the film itself in its place once it is tapped. Nothing is loaded before that. */
function Film({ film, words }: { film: StatusCampaignProps["film"]; words: CampaignWords }) {
  const player = useRef<HTMLVideoElement>(null);
  const [watching, setWatching] = useState(false);
  // The button is gone then, and the player has its own.
  useEffect(() => {
    if (watching) player.current?.focus();
  }, [watching]);

  return (
    <div className="relative mx-auto mt-6 w-full max-w-64">
      <video
        ref={player}
        poster={film.cover}
        preload="none"
        playsInline
        controls={watching}
        aria-label={words.filmLabel}
        className="aspect-[9/16] w-full rounded-2xl bg-black object-cover"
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
            setWatching(true);
          }}
          aria-label={words.watch}
          className="absolute inset-0 grid place-items-center rounded-2xl text-white"
        >
          <span className="grid size-16 place-items-center rounded-full bg-black/65">
            <StickerIcon name="play" className="size-9" />
          </span>
        </button>
      )}
    </div>
  );
}

function Lock({
  words: allWords,
  lang,
  name,
  caption,
  way,
  film,
  preview,
  onLang,
  onOpen,
}: StatusCampaignProps & { name: string; onLang: (lang: CampaignLang) => void; onOpen: (pass: string, shared: boolean) => void }) {
  const words = allWords[lang];
  const [now, setNow] = useState<CampaignAnswer | null>(null);
  // The state the visit was in when the visitor left for WhatsApp.
  const [leftAt, setLeftAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<"lost" | "wait" | "cookies" | "quick" | null>(null);
  // Why there is a new code without the visitor asking for one.
  const [again, setAgain] = useState<"failed" | "expired" | null>(null);

  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const beginning = useRef<Promise<CampaignAnswer | null> | null>(null);
  // Answers can overtake each other. An older one never replaces a newer one.
  const turns = useRef({ asked: 0, shown: 0 });
  const answeredAt = useRef(0);
  const missed = useRef(false);
  // The visitor took the film and the server has not heard of it: the connection can go just when WhatsApp opens.
  const untold = useRef(false);

  const away = now !== null && (leftAt === now.since || (now.state === "CODE_ISSUED" && now.tapped));
  const view = viewOf(now, away);
  const direct = (now?.way ?? way) === "direct";
  // How far the way over our WhatsApp is: the code, the film, the Status.
  const at = { start: null, waiting: 0, sending: 1, sent: 2, taken: null }[view];

  /** Asks the server, shows what it says, and opens the compressor when the visitor is through. */
  async function ask(said?: { do: string }): Promise<CampaignAnswer | null> {
    // The visit is in a cookie, so without them it would begin again each time.
    if (!navigator.cookieEnabled) {
      setTrouble("cookies");
      return null;
    }
    const turn = ++turns.current.asked;
    try {
      const response = await askCampaign(said && { ...said, preview: preview?.token });
      if (response.status === 404) {
        // The visit is gone, so it begins again. Twice means that the cookie does not stay.
        if (missed.current) {
          setTrouble("cookies");
          return null;
        }
        missed.current = true;
        return ask({ do: "show" });
      }
      if (response.status === 429) {
        setTrouble("wait");
        return null;
      }
      // 409: what the visitor said cannot be true yet. The answer says where they are.
      if (!response.ok && response.status !== 409) throw new Error(String(response.status));
      const answer = (await response.json()) as CampaignAnswer;
      if (answer.pass !== undefined) {
        onOpen(answer.pass, answer.state === "ACCESS_UNLOCKED");
        return null;
      }
      // A look in between leaves the word about it standing, and so does one that
      // began before whatever went wrong.
      if (said) setTrouble(answer.early ? "quick" : null);
      else if (turn === turns.current.asked) setTrouble((was) => (was === "quick" ? was : null));
      if (said?.do !== "show") missed.current = false;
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

  // One that did not work is forgotten, so the next tap begins again.
  const begin = () =>
    (beginning.current ??= ask({ do: "show" }).then((answer) => {
      if (!answer) beginning.current = null;
      return answer;
    }));
  useEffect(() => {
    void begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page appears
  }, []);

  /** Tells the server that the visitor takes the film from the page. A quick tap can be ahead of the visit's beginning. */
  async function take() {
    untold.current = true;
    await begin();
    if (untold.current && (await ask({ do: "direct" }))?.taken) untold.current = false;
  }

  /** And that they closed the share menu instead. */
  async function giveBack() {
    untold.current = false;
    await begin();
    await ask({ do: "back" });
  }

  /** Something the visitor does with a button. */
  async function press(what: "shared" | "again") {
    setBusy(true);
    if (untold.current) await take();
    await ask({ do: what });
    setBusy(false);
  }

  const share = useShareFilm({
    active: direct,
    src: film.src,
    caption,
    onTake: () => void take(),
    onBack: () => void giveBack(),
    onShared: () => press("shared"),
  });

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
      if (document.hidden) return;
      if (untold.current) void take();
      else if (turns.current.shown > 0) void ask();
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
  const renew = now?.state === "RETRY_AVAILABLE" && now.way === "chat" && !now.ask && !now.film;
  useEffect(() => {
    if (!renew) return;
    // Somebody who never tapped the button needs no word about its code.
    const why = now?.why ? "failed" : now?.tapped ? "expired" : null;
    void ask({ do: "again" }).then(() => setAgain(why));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time a code is used up
  }, [renew]);

  // What comes next begins at the top, which can be out of sight by now. On a
  // small phone it begins at its own heading, so its button is in sight too.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view || !page.current) return;
    shown.current = view;
    showTop(page.current);
    const button = view !== "start" && actions.current?.querySelector("a, button");
    if (button && button.getBoundingClientRect().bottom > window.innerHeight) title.current?.scrollIntoView({ block: "start" });
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [view]);

  const failed = again ?? (now?.state === "RETRY_AVAILABLE" && now.why === "failed" ? "failed" : null);
  // They went to our WhatsApp and nobody is there. Without that there is nothing to explain.
  const instead = direct && now?.tapped && now.why !== "limit" ? "instead" : null;
  // Just above the button, where the visitor is looking.
  const said = trouble ?? (direct ? share.note : null) ?? (view !== "start" ? null : direct ? instead : failed);
  const alert = said && (
    <p
      role="alert"
      className={`max-w-xl font-medium text-balance ${trouble ? "text-red-700 dark:text-red-300" : "text-neutral-900 dark:text-white"}`}
    >
      {words[said]}
    </p>
  );

  const chatButton = (label: string, className: string, icon: boolean): ReactNode => {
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

  /** The button that passes our film on straight from here, in the way this browser can. */
  const shareButton = (className: string): ReactNode => {
    const took = () => {
      share.clearNote();
      void take();
    };
    if (share.kind === "file") {
      return (
        <a className={className} href={film.src} download={FILM_NAME} onClick={took}>
          <StickerIcon name="download" className="size-5 shrink-0" />
          {words.download}
        </a>
      );
    }
    if (share.kind === "link") {
      return (
        <a className={className} href={whatsAppWith(caption)} target="_blank" rel="noopener noreferrer" onClick={took}>
          <WhatsAppIcon />
          {words.share}
        </a>
      );
    }
    return (
      <button type="button" className={className} disabled={busy || share.percent !== null} onClick={() => void share.share()}>
        <WhatsAppIcon />
        {share.percent === null ? words.share : `${words.loading} ${share.percent}%`}
      </button>
    );
  };
  const howDirect = { film: words.howFilm, "film only": words.howFilm, link: words.howLink, file: words.howFile }[share.kind];

  const paragraphs = words.body.split("\n\n");
  if (direct && words.directBody) paragraphs.splice(-1, 1, words.directBody);

  const confirm = (
    <button type="button" className={PRIMARY} disabled={busy} onClick={() => void press("shared")}>
      {words.confirm}
    </button>
  );
  const copyCaption = <Copy text={caption} label={words.copyCaption} done={words.copied} className={SECONDARY} />;

  return (
    <>
      <div ref={page} className="relative isolate scroll-mt-24 overflow-x-clip px-5 pt-3 pb-14 text-center lg:pt-5">
        <div role="group" aria-label="Language" className="flex justify-center gap-2">
          {CAMPAIGN_LANGS.map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={code === lang}
              onClick={() => onLang(code)}
              className={`min-h-11 px-3 ${code === lang ? "font-semibold text-neutral-900 underline decoration-violet-600 decoration-2 underline-offset-4 dark:text-white" : "text-neutral-700 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"}`}
            >
              {CAMPAIGN_LANG_NAMES[code]}
            </button>
          ))}
        </div>

        <div aria-hidden="true" className="lock-picture" />
        <h1
          lang="en"
          className={`font-display mx-auto font-bold tracking-tight text-balance text-neutral-900 sm:max-w-none sm:text-4xl dark:text-white ${view === "start" ? "mt-4 max-w-80 text-3xl" : "mt-7 text-lg sm:mt-4"}`}
        >
          {name}
        </h1>
        {view === "start" && <p className={`mt-2 font-medium ${TEXT}`}>{words.locked}</p>}

        <div role="status" className="mt-5 grid gap-3 empty:hidden">
          {view !== "start" && (
            <h2 ref={title} tabIndex={-1} className={`scroll-mt-24 outline-none! ${HEADING}`}>
              {{ waiting: words.sendTitle, sending: words.sending, sent: words.sent, taken: words.taken }[view]}
            </h2>
          )}
          {view === "waiting" && <p className={TEXT}>{words.sendBody}</p>}
          {at !== null && (
            <Steps
              at={at}
              lines={[
                at > 0 ? words.received : words.stepCode,
                at > 1 && now?.film === "delivered" ? words.delivered : words.stepVideo,
                words.stepStatus,
              ]}
            />
          )}
          {(view === "sent" || view === "taken") && <p className={TEXT}>{words.next}</p>}
        </div>

        <div ref={actions} className="mx-auto mt-5 flex max-w-sm flex-col items-center gap-3">
          {view !== "sent" && alert}

          {view === "start" && (
            <>
              {direct ? shareButton(PRIMARY) : chatButton(words.get, PRIMARY, true)}
              <div className="w-screen max-w-full sm:w-xl sm:max-w-xl">
                <p className={SMALL}>{direct ? howDirect : words.how}</p>
                {!direct && (
                  <p className={`mt-2 ${SMALL}`}>
                    {words.number}{" "}
                    <a href="/privacy" target="_blank" className="underline underline-offset-2">
                      {words.privacy}
                    </a>
                  </p>
                )}
              </div>
            </>
          )}

          {view === "waiting" && (
            <>
              {chatButton(words.openAgain, PRIMARY, true)}
              {now?.ask && (
                <details className="group w-full">
                  <summary className={SUMMARY}>
                    {words.notOpen}
                    <StickerIcon name="more" className="size-5 shrink-0 group-open:rotate-180" />
                  </summary>
                  <p className={SMALL}>{words.notOpenBody}</p>
                  <dl className="mt-2 grid gap-4">
                    {[
                      [words.message, now.ask.message],
                      [words.ourNumber, now.ask.number],
                    ].map(([label, text]) => (
                      <div key={label} className="grid gap-1">
                        <dt className={SMALL}>{label}</dt>
                        <dd translate="no" className="text-lg font-medium break-all text-neutral-900 dark:text-white">
                          {text}
                        </dd>
                        <Copy text={text} label={words.copy} done={words.copied} className={QUIET} />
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
            </>
          )}

          {view === "sent" && (
            <>
              {alert}
              {confirm}
              <details className="group w-full">
                <summary className={SUMMARY}>
                  {words.howToPost}
                  <StickerIcon name="more" className="size-5 shrink-0 group-open:rotate-180" />
                </summary>
                <ol className="grid list-inside list-decimal gap-2 pt-1 pb-4 text-pretty text-neutral-700 dark:text-neutral-300">
                  {words.postSteps.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ol>
                {copyCaption}
              </details>
              {now?.why === "failed" && (
                <p role="alert" className="text-neutral-800 dark:text-neutral-200">
                  {words.failed}
                </p>
              )}
              {now?.state === "CODE_ISSUED" && !direct
                ? chatButton(words.openAgain, SECONDARY, false)
                : !direct && (
                    <button type="button" disabled={busy} onClick={() => void press("again")} className={QUIET}>
                      {words.resend}
                    </button>
                  )}
            </>
          )}

          {view === "taken" && (
            <>
              {confirm}
              {shareButton(SECONDARY)}
              {copyCaption}
            </>
          )}
        </div>

        {view === "start" && (
          <div className="mt-10 grid gap-3 lg:mt-8">
            <h2 className={HEADING}>{words.headline}</h2>
            {paragraphs.map((text) => (
              <p key={text} className={TEXT}>
                {text}
              </p>
            ))}
          </div>
        )}
      </div>

      {view === "start" && (
        <div className="px-5 pb-14 text-center">
          <h2 className={HEADING}>{words.filmTitle}</h2>
          {/* The one that our number sends is larger than the one here. */}
          {film.about && <p className="mt-1 text-neutral-600 dark:text-neutral-400">{direct ? film.about.split(",")[0] : film.about}</p>}
          <Film film={film} words={words} />
        </div>
      )}
    </>
  );
}

/** The lock, and the compressor in its place once the visitor is through. */
export default function StatusCampaign({ hero, ...props }: StatusCampaignProps & { name: string; hero: ReactNode }) {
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
      <section lang={lang} style={{ fontFamily: LETTERS }}>
        {props.preview && (
          <p lang="en" className="px-4 pt-4 text-center text-sm font-medium text-neutral-800 dark:text-neutral-200">
            {PREVIEW_NOTES[props.preview.kind]}
          </p>
        )}
        <Lock
          {...props}
          lang={lang}
          onLang={(next) => {
            setLang(next);
            rememberLang(next);
          }}
          onOpen={(pass, shared) => setOpened({ pass, shared })}
        />
      </section>
    );
  }
  return (
    <section ref={tool} tabIndex={-1} className="scroll-mt-24 pt-8 pb-12 outline-none! sm:pt-12 sm:pb-16">
      {hero}
      {opened.shared && (
        <p
          role="status"
          lang={lang}
          style={{ fontFamily: LETTERS }}
          className="mx-auto mt-6 max-w-xl px-4 text-center leading-relaxed font-medium text-balance text-neutral-900 dark:text-white"
        >
          {props.words[lang].done}
        </p>
      )}
      <div className="mt-7">
        <StatusVideoMaker pass={opened.pass} count />
      </div>
    </section>
  );
}

/** Counts a visit that came by the link in a shared caption. Shows nothing. */
export function CampaignVisitor({ word }: { word: string }) {
  useEffect(() => {
    void askCampaign({ do: "ref", r: word }).catch(() => {});
  }, [word]);
  return null;
}
