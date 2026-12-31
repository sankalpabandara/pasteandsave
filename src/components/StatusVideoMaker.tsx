"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import AdSlot from "@/components/ads/AdSlot";
import { STATUS_VIDEO_HD_SETTING, STATUS_VIDEO_POST_STEPS, STATUS_VIDEO_WHATSAPP_STEPS } from "@/content/status-video-guide";
import {
  STATUS_MAX_SECONDS,
  STATUS_PART_SECONDS,
  splitParts,
  type StatusPartSeconds,
  type StatusQuality,
} from "@/lib/status-clip";
import type { StatusVideo } from "@/lib/status-encoder";

// The Status video tool: a video in, clips ready for WhatsApp Status out. All
// of it happens in this browser. A finished clip goes to the server only when
// the visitor taps Get it on WhatsApp.

type Clip = { url: string; file: File; seconds: number };

/** One clip on its way to the visitor's WhatsApp. */
type Delivery = { kind: "sending"; percent: number } | { kind: "ready"; chat: string } | { kind: "error"; message: string };

type Stage =
  | { kind: "empty" }
  | { kind: "opening" }
  | { kind: "ready" }
  | { kind: "working"; part: number; share: number }
  | { kind: "done" };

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

/** Uploads a clip and gives back the address of the chat with its code typed in. */
function sendClip(file: File, onProgress: (percent: number) => void, signal: AbortSignal): Promise<string> {
  // fetch cannot report how much of an upload is done, so this is the older way.
  return new Promise((resolve, reject) => {
    const lost = "The clip could not be sent. Check your connection and try again.";
    const request = new XMLHttpRequest();
    request.open("POST", "/api/sticker/clip");
    request.setRequestHeader("Content-Type", "video/mp4");
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    request.onerror = () => reject(new Error(lost));
    request.onload = () => {
      let answer: { chat?: unknown; error?: unknown } | null = null;
      try {
        answer = JSON.parse(request.responseText);
      } catch {
        // Not our own answer; reported as lost below.
      }
      const chat = answer?.chat;
      if (request.status === 200 && typeof chat === "string" && chat.startsWith("https://wa.me/")) resolve(chat);
      else reject(new Error(typeof answer?.error === "string" ? answer.error : lost));
    };
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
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
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-neutral-700 dark:text-neutral-300">{legend}</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-black/15 text-sm font-semibold text-neutral-800 has-checked:border-violet-600 has-checked:bg-violet-600 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-violet-600 dark:border-white/20 dark:text-neutral-100"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function StatusVideoMaker() {
  const [stage, setStage] = useState<Stage>({ kind: "empty" });
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [quality, setQuality] = useState<StatusQuality>("1080");
  const [length, setLength] = useState<StatusPartSeconds>(30);
  const [clips, setClips] = useState<Clip[]>([]);
  const [silent, setSilent] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [onWhatsApp, setOnWhatsApp] = useState(false);
  // By the clip's own address, so a new set of clips starts fresh.
  const [deliveries, setDeliveries] = useState<Record<string, Delivery>>({});

  const videoRef = useRef<StatusVideo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const uploadsRef = useRef<AbortController | null>(null);
  // Counts the chosen files, so a slow one cannot replace a newer choice.
  const turnRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  function link(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    urlsRef.current.push(url);
    return url;
  }

  /** Stops any work and lets go of every file held in memory. */
  function release() {
    turnRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    uploadsRef.current?.abort();
    uploadsRef.current = null;
    videoRef.current?.input.dispose();
    videoRef.current = null;
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
  }

  useEffect(() => release, []);

  // The button is offered only while our WhatsApp number is online. Asked again
  // each time clips are made: the page can stay open for hours.
  const making = stage.kind === "working" || stage.kind === "done";
  useEffect(() => {
    if (!making) return;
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
  }, [making]);

  async function deliver(clip: Clip) {
    const set = (delivery: Delivery) => setDeliveries((old) => ({ ...old, [clip.url]: delivery }));
    const controller = (uploadsRef.current ??= new AbortController());
    set({ kind: "sending", percent: 0 });
    try {
      const chat = await sendClip(clip.file, (percent) => set({ kind: "sending", percent }), controller.signal);
      set({ kind: "ready", chat });
    } catch (err) {
      set({ kind: "error", message: (err as Error).message });
    }
  }

  // Leaving in the middle throws the work away, so the browser asks first.
  const working = stage.kind === "working";
  useEffect(() => {
    if (!working) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [working]);

  async function choose(file: File | undefined) {
    if (!file) return;
    release();
    const turn = turnRef.current;
    setError(null);
    setClips([]);
    setSilent(false);
    setPreview(null);
    setStage({ kind: "opening" });
    try {
      const { openVideo } = await import("@/lib/status-encoder");
      const video = await openVideo(file);
      if (turn !== turnRef.current) {
        video.input.dispose();
        return;
      }
      videoRef.current = video;
      setDuration(video.duration);
      setPreview(link(file));
      setStage({ kind: "ready" });
    } catch (err) {
      if (turn !== turnRef.current) return;
      setError(await message(err));
      setStage({ kind: "empty" });
    }
  }

  async function message(err: unknown): Promise<string> {
    const encoder = await import("@/lib/status-encoder").catch(() => null);
    if (!encoder) return "The page could not finish loading. Check your connection and try again.";
    return err instanceof encoder.StatusError ? err.message : "Something went wrong. Please try again.";
  }

  async function compress() {
    const video = videoRef.current;
    if (!video) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const parts = splitParts(video.duration, length);
    setError(null);
    setClips([]);
    setSilent(false);
    setStage({ kind: "working", part: 1, share: 0 });
    // Phones pause the page when the screen turns off. Not every browser can
    // keep it on, and it is fine when this one cannot.
    const lock = await navigator.wakeLock?.request("screen").catch(() => null);
    try {
      const { makeClip } = await import("@/lib/status-encoder");
      for (const [i, part] of parts.entries()) {
        const clip = await makeClip(
          video,
          part,
          quality,
          (share) => {
            if (!signal.aborted) setStage({ kind: "working", part: i + 1, share });
          },
          signal,
        );
        if (signal.aborted) return;
        const name = parts.length > 1 ? `status part ${i + 1}.mp4` : "status.mp4";
        const file = new File([clip.blob], name, { type: "video/mp4" });
        setCanShare(Boolean(navigator.canShare?.({ files: [file] })));
        setClips((old) => [...old, { url: link(file), file, seconds: clip.seconds }]);
        if (clip.silent) setSilent(true);
        if (i + 1 < parts.length) setStage({ kind: "working", part: i + 2, share: 0 });
      }
      setStage({ kind: "done" });
    } catch (err) {
      if (signal.aborted) return;
      setError(await message(err));
      setStage({ kind: "ready" });
    } finally {
      void lock?.release().catch(() => {});
    }
  }

  function cancel() {
    abortRef.current?.abort();
    setClips([]);
    setStage({ kind: "ready" });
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

  const parts = duration ? splitParts(duration, length) : [];
  const total = parts.length;
  const overall = stage.kind === "working" ? Math.round(((stage.part - 1 + stage.share) / total) * 100) : 0;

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

      <div className={CARD} onDragOver={(e) => e.preventDefault()} onDrop={stage.kind === "working" ? (e) => e.preventDefault() : drop}>
        {error && (
          <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </p>
        )}

        {(stage.kind === "empty" || stage.kind === "opening") && (
          <div className="text-center">
            <button
              type="button"
              className={PRIMARY}
              disabled={stage.kind === "opening"}
              onClick={() => inputRef.current?.click()}
            >
              {stage.kind === "opening" ? "Opening your video" : "Choose a video"}
            </button>
            <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
              Your video is compressed on this device. The first {STATUS_MAX_SECONDS / 60} minutes are used.
            </p>
          </div>
        )}

        {(stage.kind === "ready" || stage.kind === "working") && preview && (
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
            {stage.kind === "ready" ? (
              <div className="grid gap-4">
                <Choice
                  legend="Quality"
                  name="quality"
                  value={quality}
                  onChange={setQuality}
                  options={[
                    { value: "1080", label: "1080p" },
                    { value: "720", label: "720p" },
                  ]}
                />
                <Choice
                  legend="Length of each part"
                  name="length"
                  value={length}
                  onChange={setLength}
                  options={STATUS_PART_SECONDS.map((s) => ({ value: s, label: `${s} seconds` }))}
                />
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {total === 1 ? `Makes one clip, ${clock(parts[0].end)} long.` : `Makes ${total} parts.`}
                  {duration > STATUS_MAX_SECONDS + 1 && ` Only the first ${STATUS_MAX_SECONDS / 60} minutes are used.`}
                </p>
                <button type="button" className={PRIMARY} onClick={() => void compress()}>
                  Compress video
                </button>
                <button type="button" className={SECONDARY} onClick={() => inputRef.current?.click()}>
                  Choose another video
                </button>
              </div>
            ) : (
              <div>
                <p className="font-semibold text-neutral-900 dark:text-white" aria-live="polite">
                  {total === 1 ? "Compressing your video" : `Compressing part ${stage.part} of ${total}`}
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
                <button type="button" className={`${SECONDARY} mt-4 w-full`} onClick={cancel}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {stage.kind === "done" && (
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
            {clips.length === 1 ? "Your clip is ready" : `Your ${clips.length} parts are ready`}
          </h2>
        )}

        {clips.length > 0 && (
          <ul className={`divide-y divide-(--hairline) ${stage.kind === "done" ? "mt-2" : "mt-5"}`}>
            {clips.map((clip, i) => {
              const delivery = deliveries[clip.url];
              return (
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
                  {canShare && !onWhatsApp && (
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
                {onWhatsApp && (
                  <div className="w-full">
                    {delivery?.kind === "ready" ? (
                      <>
                        <a className={PRIMARY} href={delivery.chat} target="_blank" rel="noopener noreferrer">
                          Open WhatsApp
                        </a>
                        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                          Send the code that is already typed. It works once, for one hour.
                        </p>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={PRIMARY}
                        disabled={delivery?.kind === "sending"}
                        onClick={() => void deliver(clip)}
                      >
                        {delivery?.kind === "sending" ? `Sending ${delivery.percent}%` : "Get it on WhatsApp"}
                      </button>
                    )}
                    {delivery?.kind === "error" && (
                      <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
                        {delivery.message}
                      </p>
                    )}
                  </div>
                )}
              </li>
              );
            })}
          </ul>
        )}

        {silent && (
          <p className="mt-2 text-sm text-neutral-700 dark:text-neutral-300">
            This browser could not keep the sound. Open the page in Chrome or Edge to keep it.
          </p>
        )}

        {stage.kind === "done" && (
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
                WhatsApp can still compress it again on some phones, so try one part first.
              </p>
              {onWhatsApp && (
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  Getting it on WhatsApp sends the clip to our server and shows our number your phone number. We delete
                  the clip from our server once it is delivered.
                </p>
              )}
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button type="button" className={SECONDARY} onClick={() => setStage({ kind: "ready" })}>
                Change quality or length
              </button>
              <button type="button" className={SECONDARY} onClick={() => inputRef.current?.click()}>
                Choose another video
              </button>
            </div>
          </>
        )}
      </div>

      {working && <AdSlot slot="downloadWait" className="mt-4" />}
    </div>
  );
}
