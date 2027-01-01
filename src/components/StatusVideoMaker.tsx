"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { askCampaign } from "@/components/ask-campaign";
import AdSlot from "@/components/ads/AdSlot";
import { STATUS_VIDEO_HD_SETTING, STATUS_VIDEO_POST_STEPS, STATUS_VIDEO_WHATSAPP_STEPS } from "@/content/status-video-guide";
import {
  STATUS_CAPTION_MAX,
  STATUS_CONNECTIONS,
  STATUS_MAX_SECONDS,
  STATUS_PART_SECONDS,
  clipPreset,
  cutPieces,
  partBytes,
  splitParts,
  videoBitrate,
  type StatusPartSeconds,
  type StatusQuality,
} from "@/lib/status-clip";
import type { StatusClip, StatusVideo } from "@/lib/status-encoder";

// The Status video tool: a video in, clips ready for WhatsApp Status out. All
// of it happens in this browser. The finished clips go to the server only when
// the visitor taps Get it on WhatsApp.
//
// Compressing starts as soon as a video is chosen, with the suggested settings,
// and starts again when they are changed. By the time the visitor taps Compress
// video, much of the wait is over.
//
// pass comes with the page (src/lib/campaign.ts) and lets the clips through to
// our WhatsApp while a campaign runs.

type Clip = Omit<StatusClip, "blob"> & { url: string; file: File };
type Source = { duration: number; width: number; height: number };

/** The clips for one choice of quality and length, made or in the making. */
type Work = {
  clips: Clip[];
  /** The part in the making, counted from 1, and how much of it is done. */
  part: number;
  share: number;
  /** When all was ready. */
  doneAt: number | null;
  /** What went wrong, in words for the visitor. */
  problem: string | null;
};

/** All clips on their way to the visitor's WhatsApp. */
type Delivery = { kind: "sending"; percent: number } | { kind: "ready"; chat: string } | { kind: "error"; message: string };

/** What the server knows an upload by, whether it made room for it, and the pieces it has. */
type Upload = { id: string; open: boolean; sent: Set<number> };

const CARD = "glass glass-hairline rounded-2xl p-5 sm:p-6";
const PRIMARY =
  "flex min-h-12 w-full items-center justify-center rounded-xl bg-violet-600 px-5 text-base font-semibold text-white transition-colors hover:bg-violet-700";
const SECONDARY =
  "flex min-h-11 items-center justify-center rounded-xl border border-black/15 px-4 text-sm font-semibold text-neutral-800 transition-colors hover:bg-black/5 dark:border-white/20 dark:text-neutral-100 dark:hover:bg-white/10";

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

function clock(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const size = (clips: Clip[]) => clips.reduce((sum, clip) => sum + clip.file.size, 0);

/** It is fine when a browser cannot keep the screen on. */
const stayAwake = async () => navigator.wakeLock?.request("screen").catch(() => null);

const canShare = (file: File) => Boolean(navigator.canShare?.({ files: [file] }));

class SendError extends Error {
  readonly status: number;
  constructor(status: number, message?: unknown) {
    super(typeof message === "string" ? message : "The video could not be sent. Check your connection and try again.");
    this.status = status;
  }
}

/**
 * A connection can die without a word, and one of six would hold up the whole
 * video. After this long without a sign of life the piece is sent over another.
 */
const SILENCE_MS = 60_000;

/** One request. fetch cannot report how much of an upload is done, so this is the older way. */
function send(method: string, address: string, body: Blob | string, signal: AbortSignal, onSent?: (bytes: number) => void) {
  return new Promise<{ chat?: unknown }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, address);
    let timer = 0;
    const listen = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => request.abort(), SILENCE_MS);
    };
    request.upload.onprogress = (e) => {
      listen();
      onSent?.(e.loaded);
    };
    request.onloadend = () => window.clearTimeout(timer);
    request.onerror = request.onabort = () => reject(new SendError(0));
    request.onload = () => {
      let answer: { chat?: unknown; error?: unknown } = {};
      try {
        answer = JSON.parse(request.responseText);
      } catch {
        // Not our own answer; reported as lost below.
      }
      if (request.status === 200) resolve(answer);
      else reject(new SendError(request.status, answer.error));
    };
    signal.addEventListener("abort", () => request.abort(), { once: true });
    listen();
    request.send(body);
  });
}

/** Sends every clip and gives back the address of the chat with their one code typed in. */
async function sendAll(
  clips: Clip[],
  pass: string,
  /** What goes along once they are there. */
  about: () => { caption: string; made: string },
  upload: Upload,
  onProgress: (share: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const address = `/api/sticker/clip?set=${upload.id}&parts=${clips.length}`;
  // Ends with the signal, and when one piece cannot be sent at all.
  const stop = new AbortController();
  signal.addEventListener("abort", () => stop.abort(), { signal: stop.signal });

  // Phones drop their connection for a moment all the time.
  async function steadily(method: string, to: string, body: Blob | string, onSent?: (bytes: number) => void) {
    for (let wait = 1000; ; wait *= 2) {
      signal.throwIfAborted();
      stop.signal.throwIfAborted();
      try {
        return await send(method, to, body, stop.signal, onSent);
      } catch (err) {
        const { status } = err as SendError;
        if (wait > 8000 || (status > 0 && status < 500)) throw err;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }

  try {
    if (!upload.open) await steadily("PUT", `${address}&pass=${pass}`, "");
    upload.open = true;
    const pieces = cutPieces(clips.map((clip) => clip.file.size));
    const sent = pieces.map(({ start, end }, i) => (upload.sent.has(i) ? end - start : 0));
    const waiting = [...pieces.keys()].filter((i) => !upload.sent.has(i));
    const connection = async () => {
      for (let i = waiting.shift(); i !== undefined; i = waiting.shift()) {
        const { part, start, end } = pieces[i];
        await steadily("PUT", `${address}&part=${part}&at=${start}`, clips[part - 1].file.slice(start, end), (bytes) => {
          sent[i!] = bytes;
          onProgress(sent.reduce((a, b) => a + b) / size(clips));
        });
        upload.sent.add(i);
        sent[i] = end - start;
      }
    };
    await Promise.all(Array.from({ length: STATUS_CONNECTIONS }, connection));
    const { chat } = await steadily("POST", address, JSON.stringify(about()));
    if (typeof chat !== "string" || !chat.startsWith("https://wa.me/")) throw new SendError(0);
    return chat;
  } finally {
    stop.abort();
  }
}

function Choice<T extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string; note?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-neutral-700 dark:text-neutral-300">{legend}</legend>
      <div className={`mt-1.5 grid gap-2 ${options.length > 2 ? "grid-cols-3" : "grid-cols-2"}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl border border-black/15 text-sm font-semibold text-neutral-800 has-checked:border-violet-600 has-checked:bg-violet-600 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-violet-600 dark:border-white/20 dark:text-neutral-100"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
            {o.note && <span className="text-xs leading-tight font-normal">{o.note}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function StatusVideoMaker({ pass, count = false }: { pass: string; count?: boolean }) {
  const [stage, setStage] = useState<"empty" | "opening" | "open">("empty");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [quality, setQuality] = useState<StatusQuality>("1080");
  const [length, setLength] = useState<StatusPartSeconds>(STATUS_PART_SECONDS[0]);
  const [work, setWork] = useState<Work | null>(null);
  // When the visitor asked for the clips. Until then they see only the choices.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const [onWhatsApp, setOnWhatsApp] = useState(false);
  const [caption, setCaption] = useState("");
  const [delivery, setDelivery] = useState<Delivery | null>(null);

  const videoRef = useRef<StatusVideo | null>(null);
  const previewRef = useRef<string | null>(null);
  // The work under way, and the addresses of its clips.
  const workRef = useRef<{ controller: AbortController; urls: string[] } | null>(null);
  // Settles when older work has wound down. Two at once are too much for a phone.
  const quietRef = useRef<Promise<void>>(Promise.resolve());
  const sendingRef = useRef<AbortController | null>(null);
  // Kept after a failure, so the next try goes on with what is missing.
  const uploadRef = useRef<Upload | null>(null);
  // Counts the chosen files, so a slow one cannot replace a newer choice.
  const turnRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const view =
    stage !== "open" ? stage : askedAt === null || !work || work.problem ? "ready" : work.doneAt === null ? "working" : "done";
  const asked = view === "working" || view === "done";
  const clips = (asked && work?.clips) || [];

  /** Takes back the clips and anything being sent. */
  function stopSending() {
    sendingRef.current?.abort();
    sendingRef.current = null;
    uploadRef.current = null;
    setDelivery(null);
  }

  /** Stops making clips and forgets those made so far. */
  function dropWork() {
    workRef.current?.controller.abort();
    workRef.current?.urls.forEach((url) => URL.revokeObjectURL(url));
    workRef.current = null;
    setWork(null);
  }

  /** Stops everything and lets go of every file held in memory. */
  function release() {
    turnRef.current++;
    stopSending();
    dropWork();
    videoRef.current?.input.dispose();
    videoRef.current = null;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
  }

  useEffect(() => release, []);

  // The button is offered only while our WhatsApp number is online. Asked when a
  // video is opened and again when its clips are wanted: the page can stay open
  // for hours.
  const question = stage === "open" ? (asked ? 2 : 1) : 0;
  useEffect(() => {
    if (!question) return;
    let gone = false;
    fetch("/api/sticker/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((s: { clips?: unknown }) => {
        if (!gone) setOnWhatsApp(s.clips === true);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [question]);

  // For somebody who came through the campaign: whether they got to open a video
  // of their own, and to a finished clip. Each is told once.
  const reached = view === "done" ? "made" : stage === "open" ? "opened" : null;
  const toldRef = useRef(new Set<string>());
  useEffect(() => {
    if (!count || !reached || toldRef.current.has(reached)) return;
    toldRef.current.add(reached);
    void askCampaign({ do: reached }).catch(() => {});
  }, [count, reached]);

  // Leaving in the middle throws the work away, so the browser asks first. And a
  // phone pauses the page when its screen turns off, so the screen stays on.
  const working = view === "working";
  const busy = working || delivery?.kind === "sending";
  useEffect(() => {
    if (!busy) return;
    const lock = stayAwake();
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
      void lock.then((l) => l?.release()).catch(() => {});
    };
  }, [busy]);

  async function deliver() {
    if (!work || !source) return;
    const controller = (sendingRef.current = new AbortController());
    // An answer that comes after a new video was chosen is not about that one.
    const set = (next: Delivery) => void (controller.signal.aborted || setDelivery(next));
    set({ kind: "sending", percent: 0 });
    const began = performance.now();
    const about = () => ({
      caption,
      made: [
        `${source.width}x${source.height} in ${quality}`,
        `${Math.round(clips.reduce((sum, clip) => sum + clip.seconds, 0))} s in ${clips.length}`,
        megabytes(size(clips)),
        `made in ${clips.reduce((sum, clip) => sum + clip.took, 0).toFixed(1)} s`,
        `by ${clips[0].way}`,
        `waited ${Math.max(0, ((work.doneAt ?? 0) - (askedAt ?? 0)) / 1000).toFixed(1)} s`,
        `sent in ${((performance.now() - began) / 1000).toFixed(1)} s`,
      ].join(", "),
    });
    const attempt = () => {
      const upload = (uploadRef.current ??= { id: crypto.randomUUID().replaceAll("-", ""), open: false, sent: new Set() });
      let percent = 0;
      const onProgress = (share: number) => {
        const now = Math.min(99, Math.floor(share * 100));
        // A piece that has to be sent again does not turn the number back.
        if (now > percent) set({ kind: "sending", percent: (percent = now) });
      };
      return sendAll(clips, pass, about, upload, onProgress, controller.signal);
    };
    try {
      const chat = await attempt().catch((err: SendError) => {
        if (err.status !== 410) throw err;
        // Our server has deleted what was sent before, so start from the beginning.
        uploadRef.current = null;
        return attempt();
      });
      set({ kind: "ready", chat });
    } catch (err) {
      set({ kind: "error", message: (err as Error).message });
    }
  }

  /** Opens the phone's own picker. */
  function pick() {
    // Loaded and asked about the encoder by the time a video is chosen.
    void import("@/lib/status-encoder").then(({ warmUp }) => warmUp()).catch(() => {});
    inputRef.current?.click();
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    release();
    const turn = turnRef.current;
    setError(null);
    setAskedAt(null);
    setCaption("");
    setPreview(null);
    setStage("opening");
    try {
      const { openVideo } = await import("@/lib/status-encoder");
      const video = await openVideo(file);
      if (turn !== turnRef.current) {
        video.input.dispose();
        return;
      }
      videoRef.current = video;
      setSource({ duration: video.duration, width: video.width, height: video.height });
      setPreview((previewRef.current = URL.createObjectURL(file)));
      setStage("open");
      begin(quality, length);
    } catch (err) {
      if (turn !== turnRef.current) return;
      setError(await message(err));
      setStage("empty");
    }
  }

  async function message(err: unknown): Promise<string> {
    const encoder = await import("@/lib/status-encoder").catch(() => null);
    if (!encoder) return "The page could not finish loading. Check your connection and try again.";
    return err instanceof encoder.StatusError ? err.message : "Something went wrong. Please try again.";
  }

  /** Starts on the clips for this choice, in place of any other. */
  function begin(quality: StatusQuality, length: StatusPartSeconds) {
    const video = videoRef.current;
    if (!video) return;
    dropWork();
    const controller = new AbortController();
    const { signal } = controller;
    const urls: string[] = [];
    workRef.current = { controller, urls };
    const parts = splitParts(video.duration, length);
    let now: Work = { clips: [], part: 1, share: 0, doneAt: null, problem: null };
    const update = (next: Partial<Work>) => {
      now = { ...now, ...next };
      if (!signal.aborted) setWork(now);
    };
    update({});
    const quiet = quietRef.current;
    quietRef.current = (async () => {
      await Promise.race([quiet, new Promise((resolve) => setTimeout(resolve, 3000))]);
      try {
        const { makeClip } = await import("@/lib/status-encoder");
        for (const [i, part] of parts.entries()) {
          update({ part: i + 1, share: 0 });
          const { blob, ...clip } = await makeClip(video, part, quality, (share) => update({ share }), signal);
          signal.throwIfAborted();
          const file = new File([blob], parts.length > 1 ? `status part ${i + 1}.mp4` : "status.mp4", { type: "video/mp4" });
          const url = URL.createObjectURL(file);
          urls.push(url);
          update({ clips: [...now.clips, { ...clip, url, file }] });
        }
        update({ doneAt: performance.now() });
      } catch (err) {
        if (!signal.aborted) update({ problem: await message(err) });
      }
    })();
  }

  function compress() {
    setError(null);
    stopSending();
    // Already under way since the video was chosen, unless it went wrong.
    if (!work || work.problem) begin(quality, length);
    setAskedAt(performance.now());
  }

  /** Another quality or length. */
  function change(quality: StatusQuality, length: StatusPartSeconds) {
    setQuality(quality);
    setLength(length);
    setError(null);
    setAskedAt(null);
    begin(quality, length);
  }

  async function share(file: File) {
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      // Closing the share sheet is not a problem worth a message.
      if ((err as Error).name !== "AbortError") setError("Sharing did not work here. Save the clip instead.");
    }
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    void choose(e.dataTransfer.files[0]);
  }

  /** The choices once more. The clips stay until another choice is made. */
  function back() {
    stopSending();
    setAskedAt(null);
  }

  const duration = source?.duration ?? 0;
  const parts = duration ? splitParts(duration, length) : [];
  const total = parts.length;
  const all = total === 2 ? "both parts" : `all ${total} parts`;
  const whole = Math.min(duration, STATUS_MAX_SECONDS);
  const preset = clipPreset(quality, source?.width ?? 9, source?.height ?? 16);
  const weight = parts.reduce((sum, p) => sum + partBytes(preset, p.end - p.start, whole), 0);
  const about = `about ${Math.max(1, Math.round(weight / 1_000_000))} MB`;
  /** The fewest bits per second any part gets with this length. */
  const detail = (s: StatusPartSeconds) =>
    Math.min(...splitParts(duration, s).map((p) => videoBitrate(preset, p.end - p.start, whole)));
  const long = duration > 0 && splitParts(duration, 30).length > 1;
  const small = source !== null && Math.min(source.width, source.height) < 1000;
  const iphone = typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);
  const overall = work ? Math.round(((work.part - 1 + work.share) / total) * 100) : 0;
  const problem = error ?? (askedAt === null ? null : (work?.problem ?? null));

  return (
    <div className="mx-auto max-w-2xl px-4">
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a video"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className={CARD} onDragOver={(e) => e.preventDefault()} onDrop={working ? (e) => e.preventDefault() : drop}>
        {problem && (
          <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {problem}
          </p>
        )}

        {(view === "empty" || view === "opening") && (
          <div className="text-center">
            <button type="button" className={PRIMARY} disabled={view === "opening"} onClick={pick}>
              {view === "opening" ? "Opening your video" : "Choose a video"}
            </button>
            <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
              Your video is compressed on this device. The first {STATUS_MAX_SECONDS / 60} minutes are used.
            </p>
          </div>
        )}

        {(view === "ready" || working) && preview && (
          <div className="grid gap-5 sm:grid-cols-[11rem_1fr] sm:items-center">
            <video
              src={preview}
              controls
              playsInline
              muted
              preload="metadata"
              aria-label="Your video"
              className="mx-auto max-h-56 max-w-full rounded-xl bg-black sm:max-h-72"
            />
            {view === "ready" ? (
              <div className="grid gap-4">
                <Choice
                  legend="Quality"
                  name="quality"
                  value={quality}
                  onChange={(q) => change(q, length)}
                  options={[
                    { value: "max", label: "Highest", note: "Large files" },
                    { value: "1080", label: "1080p", note: "Suggested" },
                    { value: "720", label: "720p", note: "Small files" },
                  ]}
                />
                {quality === "max" && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Has the most detail. Some phones make it smaller on Status. If yours does, choose 1080p.
                  </p>
                )}
                {long && (
                  <Choice
                    legend="Length of each part"
                    name="length"
                    value={length}
                    onChange={(s) => change(quality, s)}
                    options={STATUS_PART_SECONDS.map((s, i) => ({
                      value: s,
                      label: `${s} seconds`,
                      note: i === 0 ? "Suggested" : detail(s) > detail(STATUS_PART_SECONDS[0]) * 1.2 ? "More detail" : undefined,
                    }))}
                  />
                )}
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {total === 1 ? `Makes one clip, ${clock(parts[0].end)} long, ${about}.` : `Makes ${total} parts, ${about} together.`}
                  {duration > STATUS_MAX_SECONDS + 1 && ` Only the first ${STATUS_MAX_SECONDS / 60} minutes are used.`}
                </p>
                {small && (
                  <p className="text-sm text-neutral-800 dark:text-neutral-200">
                    This video is only {source.width} by {source.height} pixels, and the clip cannot show more detail than
                    that. Use the original from your camera if you have it.
                    {iphone && " If you filmed it larger, save it to Files first and choose it from there."}
                  </p>
                )}
                <button type="button" className={PRIMARY} onClick={compress}>
                  Compress video
                </button>
                <button type="button" className={SECONDARY} onClick={pick}>
                  Choose another video
                </button>
              </div>
            ) : (
              <div>
                <p className="font-semibold text-neutral-900 dark:text-white" aria-live="polite">
                  {total === 1 ? "Compressing your video" : `Compressing part ${work?.part} of ${total}`}
                </p>
                <div
                  role="progressbar"
                  aria-label="Compressing"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={overall}
                  className="mt-3 h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
                >
                  <div className="h-full bg-violet-600" style={{ width: `${overall}%` }} />
                </div>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  <span className="tabular-nums">{overall}%</span> done. Keep this page open and the screen on.
                </p>
                <button type="button" className={`${SECONDARY} mt-4 w-full`} onClick={dropWork}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {view === "done" && (
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
            {clips.length === 1 ? "Your clip is ready" : `Your ${clips.length} parts are ready`}
          </h2>
        )}

        {view === "done" && onWhatsApp && (
          <div className="mt-4">
            <label htmlFor="caption" className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Caption, if you want one
            </label>
            <textarea
              id="caption"
              rows={2}
              maxLength={STATUS_CAPTION_MAX}
              value={caption}
              disabled={delivery?.kind === "sending" || delivery?.kind === "ready"}
              onChange={(e) => setCaption(e.target.value)}
              className="mt-1.5 block w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-base text-neutral-900 disabled:opacity-60 dark:border-white/20 dark:text-white"
            />
            <p className="mt-1 mb-3 text-sm text-neutral-600 dark:text-neutral-400">
              It arrives with the {total === 1 ? "video" : "first part"}, ready to forward.
            </p>
            {delivery?.kind === "ready" ? (
              <>
                <a className={PRIMARY} href={delivery.chat} target="_blank" rel="noopener noreferrer">
                  Open WhatsApp
                </a>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  Send the code that is already typed{total > 1 && `, and ${all} arrive in the chat`}. It works
                  once, for one hour.
                </p>
                <button
                  type="button"
                  className={`${SECONDARY} mt-2 w-full`}
                  onClick={stopSending}
                >
                  Get a new code
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={delivery?.kind === "sending"}
                  onClick={() => void deliver()}
                >
                  {delivery?.kind === "sending"
                    ? `Sending ${delivery.percent}%`
                    : total === 1
                      ? "Get it on WhatsApp"
                      : `Get ${all} on WhatsApp`}
                </button>
                {delivery?.kind === "error" ? (
                  <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                    {delivery.message}
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                    {delivery ? "Keep this page open until it is sent." : `This sends ${megabytes(size(clips))}.`}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {clips.length > 0 && (
          <ul className={`divide-y divide-(--hairline) ${view === "done" ? "mt-2" : "mt-5"}`}>
            {clips.map((clip, i) => (
              <li key={clip.url} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3">
                <video
                  src={clip.url}
                  controls={false}
                  muted
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  className="h-24 w-[3.6rem] shrink-0 rounded-lg bg-black object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-neutral-900 dark:text-white">
                    {total === 1 ? "Clip" : `Part ${i + 1}`}
                  </p>
                  <p className="text-sm text-neutral-600 tabular-nums dark:text-neutral-400">
                    {clock(clip.seconds)}, {megabytes(clip.file.size)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                  {/* A shared clip is uploaded by the phone, and WhatsApp compresses it
                      again. So Share is only here while our number cannot send it. */}
                  {!onWhatsApp && canShare(clip.file) && (
                    <button
                      type="button"
                      className="flex min-h-11 items-center justify-center rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-violet-700"
                      onClick={() => void share(clip.file)}
                    >
                      Share
                    </button>
                  )}
                  <a className={SECONDARY} href={clip.url} download={clip.file.name}>
                    Save
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}

        {clips.some((clip) => clip.silent) && (
          <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">
            This browser could not keep the sound. Open the page in Chrome or Edge to keep it.
          </p>
        )}

        {view === "done" && (
          <>
            <div className="mt-3 border-t border-(--hairline) pt-4">
              <h3 className="font-semibold text-neutral-900 dark:text-white">Post it like this</h3>
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-neutral-700 dark:text-neutral-300">
                {(onWhatsApp ? STATUS_VIDEO_WHATSAPP_STEPS : STATUS_VIDEO_POST_STEPS).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">{STATUS_VIDEO_HD_SETTING}</p>
              <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                WhatsApp can still compress it again on some phones, so look at your first one from another phone.
              </p>
              {onWhatsApp && (
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  Getting it on WhatsApp sends the video and your caption to our server and shows our number your phone
                  number. We delete both from our server once they are delivered.
                </p>
              )}
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button type="button" className={SECONDARY} onClick={back}>
                Change quality or length
              </button>
              <button type="button" className={SECONDARY} onClick={pick}>
                Choose another video
              </button>
            </div>
          </>
        )}
      </div>

      {/* Stays when the wait is over, which can be after a second. */}
      {asked && <AdSlot slot="downloadWait" className="mt-4" />}
    </div>
  );
}
