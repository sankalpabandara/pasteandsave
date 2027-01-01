"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { shareKind, type ShareKind } from "@/lib/share-kind";

// Sharing our film straight from the page, through the phone's own share menu.
// Used while our WhatsApp number does not send it.

/** What the file is called on the visitor's device. */
export const FILM_NAME = "pasteandsave.mp4";

/** Nothing has arrived for this long: the film is not coming. */
const STALL_MS = 15_000;

/** Words of the page, by name. */
export type ShareNote = "tapAgain" | "cancelled" | "linkInstead";

/** Waits until the page is out of sight, or in sight again. False when that takes too long. */
function sight(hidden: boolean, withinMs?: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (document.hidden === hidden) return resolve(true);
    const end = (came: boolean) => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", change);
      resolve(came);
    };
    const change = () => document.hidden === hidden && end(true);
    const timer = withinMs === undefined ? undefined : setTimeout(() => end(false), withinMs);
    document.addEventListener("visibilitychange", change);
  });
}

async function loadFilm(src: string, onPercent: (percent: number) => void, priority: "low" | "high"): Promise<File> {
  const controller = new AbortController();
  const giveUp = () => controller.abort();
  let timer = setTimeout(giveUp, STALL_MS);
  try {
    const res = await fetch(src, { signal: controller.signal, priority });
    if (!res.ok || !res.body) throw new Error(`The film answered ${res.status}`);
    const size = Number(res.headers.get("content-length"));
    const reader = res.body.getReader();
    const pieces: BlobPart[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer);
      timer = setTimeout(giveUp, STALL_MS);
      pieces.push(value);
      got += value.byteLength;
      if (size) onPercent(Math.min(99, Math.floor((got / size) * 100)));
    }
    return new File(pieces, FILM_NAME, { type: "video/mp4" });
  } finally {
    clearTimeout(timer);
  }
}

const noChanges = () => () => {};
/** The server cannot know this, so the first picture is the same for all. */
const detect = (): ShareKind =>
  shareKind({
    agent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    files: Boolean(navigator.canShare?.({ files: [new File(["."], FILM_NAME, { type: "video/mp4" })] })),
  });

export function useShareFilm(film: {
  /** Whether the film is shared from the page at all right now. */
  active: boolean;
  src: string;
  caption: string;
  /** The visitor takes the film now, and: closed the share menu without using it. */
  onTake: () => void;
  onBack: () => void;
  /** The visitor is back from sharing it. */
  onShared: () => Promise<void>;
}) {
  const detected = useSyncExternalStore(noChanges, detect, () => "film" as const);
  // Set when handing over the film turned out not to work here after all.
  const [linkOnly, setLinkOnly] = useState(false);
  const [note, setNote] = useState<ShareNote | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [percent, setPercent] = useState(0);
  const kind: ShareKind = linkOnly ? "link" : detected;
  const handsOver = kind === "film" || kind === "film only";

  const file = useRef<File | null>(null);
  const loading = useRef<Promise<File> | null>(null);
  const refused = useRef(0);

  function getFilm(priority: "low" | "high"): Promise<File> {
    return (loading.current ??= loadFilm(film.src, setPercent, priority).then(
      (loaded) => (file.current = loaded),
      (err) => {
        loading.current = null;
        throw err;
      },
    ));
  }

  // The share menu only opens right after a tap, so the film has to be here
  // before it. It is fetched once the page has settled, and not for visitors who
  // save data or are on a slow connection: they wait after the tap.
  const early = film.active && handsOver;
  useEffect(() => {
    if (!early) return;
    const line = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (line?.saveData || /[23]g/.test(line?.effectiveType ?? "")) return;
    const timer = setTimeout(() => void getFilm("low").catch(() => {}), 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getFilm is the same whenever it is made
  }, [early]);

  /** In the tap on the button, for the two kinds that hand over the film. */
  async function share() {
    setNote(null);
    let video = file.current;
    if (!video) {
      setWaiting(true);
      try {
        video = await getFilm("high");
      } catch {
        setLinkOnly(true);
        return setNote("linkInstead");
      } finally {
        setWaiting(false);
      }
      // The tap is too long ago for the browser to open the share menu.
      if (!navigator.userActivation?.isActive) return setNote("tapAgain");
    }

    // For an iPhone, and for a phone that loses the caption on the way.
    void navigator.clipboard?.writeText(film.caption).catch(() => {});
    const menu = navigator.share(kind === "film" ? { files: [video], text: film.caption } : { files: [video] });
    film.onTake();
    try {
      await menu;
    } catch (err) {
      const { name } = err as Error;
      // An iPhone can lose track of a menu that was closed. The visitor is here
      // and tapping, so it is closed, and nothing says that it was cancelled.
      if (name === "InvalidStateError") return film.onShared();
      film.onBack();
      if (name === "AbortError") return setNote("cancelled");
      if (name === "NotAllowedError" && ++refused.current < 2) return setNote("tapAgain");
      setLinkOnly(true);
      return setNote("linkInstead");
    }
    // Android answers as soon as an app is picked, just before it covers the page.
    if (kind === "film" && (await sight(true, 1500))) await sight(false);
    await film.onShared();
  }

  return { kind, share, note, percent: waiting ? percent : null, clearNote: () => setNote(null) };
}
