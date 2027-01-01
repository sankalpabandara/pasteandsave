"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import AdSlot from "@/components/ads/AdSlot";
import { STATUS_VIDEO_HD_SETTING, STATUS_VIDEO_POST_STEPS, STATUS_VIDEO_WHATSAPP_STEPS } from "@/content/status-video-guide";
import {
  STATUS_CAPTION_MAX,
  STATUS_MAX_SECONDS,
  STATUS_PART_SECONDS,
  clipPreset,
  partBytes,
  splitParts,
  videoBitrate,
  type StatusPartSeconds,
  type StatusQuality,
} from "@/lib/status-clip";
import type { StatusVideo } from "@/lib/status-encoder";

// The Status video tool: a video in, clips ready for WhatsApp Status out. All
// of it happens in this browser. The finished clips go to the server only when
// the visitor taps Get it on WhatsApp.

type Clip = { url: string; file: File; seconds: number };
type Source = { duration: number; width: number; height: number };

/** All clips on their way to the visitor's WhatsApp. */
type Delivery = { kind: "sending"; percent: number } | { kind: "ready"; chat: string } | { kind: "error"; message: string };

/** What the server knows an upload by, and how many parts it has. */
type Upload = { id: string; sent: number };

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

const size = (clips: Clip[]) => clips.reduce((sum, clip) => sum + clip.file.size, 0);

/** Phones pause the page when the screen turns off. It is fine when a browser cannot keep it on. */
const stayAwake = async () => navigator.wakeLock?.request("screen").catch(() => null);

class SendError extends Error {
  readonly status: number;
  constructor(status: number, message?: unknown) {
    super(typeof message === "string" ? message : "The video could not be sent. Check your connection and try again.");
    this.status = status;
  }
}

/** One request. fetch cannot report how much of an upload is done, so this is the older way. */
function send(method: string, address: string, body: File | string, onSent: (bytes: number) => void, signal: AbortSignal) {
  return new Promise<{ chat?: unknown }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, address);
    request.upload.onprogress = (e) => onSent(e.loaded);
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
    request.send(body);
  });
}

/** Sends every clip and gives back the address of the chat with their one code typed in. */
async function sendAll(
  clips: Clip[],
  caption: string,
  upload: Upload,
  onProgress: (percent: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const address = `/api/sticker/clip?set=${upload.id}&parts=${clips.length}`;
  // Phones drop their connection for a moment all the time.
  async function steadily(method: string, to: string, body: File | string, onSent: (bytes: number) => void) {
    for (let tries = 1; ; tries++) {
      try {
        return await send(method, to, body, onSent, signal);
      } catch (err) {
        const { status } = err as SendError;
        if (tries === 3 || (status > 0 && status < 500)) throw err;
        await new Promise((resolve) => setTimeout(resolve, 2000 * tries));
        // Another video may have been chosen in the meantime.
        signal.throwIfAborted();
      }
    }
  }
  for (; upload.sent < clips.length; upload.sent++) {
    const before = size(clips.slice(0, upload.sent));
    await steadily("PUT", `${address}&part=${upload.sent + 1}`, clips[upload.sent].file, (bytes) =>
      onProgress(Math.min(99, Math.round(((before + bytes) / size(clips)) * 100))),
    );
  }
  const { chat } = await steadily("POST", address, JSON.stringify({ caption }), () => {});
  if (typeof chat !== "string" || !chat.startsWith("https://wa.me/")) throw new SendError(0);
  return chat;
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

export default function StatusVideoMaker() {
  const [stage, setStage] = useState<Stage>({ kind: "empty" });
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [quality, setQuality] = useState<StatusQuality>("1080");
  const [length, setLength] = useState<StatusPartSeconds>(STATUS_PART_SECONDS[0]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [silent, setSilent] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [onWhatsApp, setOnWhatsApp] = useState(false);
  const [caption, setCaption] = useState("");
  const [delivery, setDelivery] = useState<Delivery | null>(null);

  const videoRef = useRef<StatusVideo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef<AbortController | null>(null);
  // Kept after a failure, so the next try goes on with the part that failed.
  const uploadRef = useRef<Upload | null>(null);
  // Counts the chosen files, so a slow one cannot replace a newer choice.
  const turnRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  function link(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    urlsRef.current.push(url);
    return url;
  }

  function stopSending() {
    sendingRef.current?.abort();
    sendingRef.current = null;
    uploadRef.current = null;
  }

  /** Stops any work and lets go of every file held in memory. */
  function release() {
    turnRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    stopSending();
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

  async function deliver() {
    const controller = (sendingRef.current = new AbortController());
    // An answer that comes after a new video was chosen is not about that one.
    const set = (next: Delivery) => void (controller.signal.aborted || setDelivery(next));
    set({ kind: "sending", percent: 0 });
    const lock = await stayAwake();
    const attempt = () => {
      const upload = (uploadRef.current ??= { id: crypto.randomUUID().replaceAll("-", ""), sent: 0 });
      return sendAll(clips, caption, upload, (percent) => set({ kind: "sending", percent }), controller.signal);
    };
    try {
      const chat = await attempt().catch((err: SendError) => {
        if (err.status !== 410) throw err;
        // Our server has deleted the parts sent before, so start from the first.
        uploadRef.current = null;
        return attempt();
      });
      set({ kind: "ready", chat });
    } catch (err) {
      set({ kind: "error", message: (err as Error).message });
    } finally {
      void lock?.release().catch(() => {});
    }
  }

  /** Forgets the clips and anything being sent, before new ones are made. */
  function clear() {
    stopSending();
    setClips([]);
    setSilent(false);
    setDelivery(null);
  }

  // Leaving in the middle throws the work away, so the browser asks first.
  const working = stage.kind === "working";
  const busy = working || delivery?.kind === "sending";
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  async function choose(file: File | undefined) {
    if (!file) return;
    release();
    const turn = turnRef.current;
    setError(null);
    clear();
    setCaption("");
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
      setSource({ duration: video.duration, width: video.width, height: video.height });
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
    clear();
    setStage({ kind: "working", part: 1, share: 0 });
    const lock = await stayAwake();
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
                    onChange={setLength}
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

        {stage.kind === "done" && onWhatsApp && (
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
                  onClick={() => {
                    stopSending();
                    setDelivery(null);
                  }}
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
          <ul className={`divide-y divide-(--hairline) ${stage.kind === "done" ? "mt-2" : "mt-5"}`}>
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
              </li>
            ))}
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
              <button
                type="button"
                className={SECONDARY}
                onClick={() => {
                  stopSending();
                  setDelivery(null);
                  setStage({ kind: "ready" });
                }}
              >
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
