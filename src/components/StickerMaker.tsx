"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useAdGate } from "@/components/ads/AdProvider";
import DownloadWait from "@/components/ads/DownloadWait";
import ReviewPrompt from "@/components/ReviewPrompt";
import { browserStore, takeReviewTurn } from "@/lib/review";
import type { DownloaderText } from "@/i18n";
import {
  apiError,
  checkUrl,
  formatDuration,
  networkErrorMessage,
  postJson,
  type InfoResult,
  type VideoTier,
} from "@/lib/downloader-client";
import {
  STICKER_DEFAULT_SECONDS,
  STICKER_MAX_SECONDS,
  STICKER_MIN_SECONDS,
  STICKER_UPLOAD_MAX_BYTES,
} from "@/lib/sticker-clip";

// The sound sticker maker: a link or a video from the device in, a sticker
// with sound out. While our WhatsApp bot is running the visitor gets a code to
// send in our group, and the bot answers with the finished sticker. When it
// is not, they get a short square MP4 with its sound, for WhatsApp's own
// sticker maker to finish.
// The page is English only, so its own words are written here; the shared
// errors (bad link, offline, too slow) come from the downloader's text so
// both tools say the same thing.

type Source = "link" | "file";

type StickerCode = { code: string; invite: string; expiresAt: number };

type Stage =
  | { kind: "idle" }
  | { kind: "uploading" | "starting" | "downloading" | "converting"; percent: number }
  | { kind: "error"; message: string }
  | { kind: "done"; jobId: string; sticker: StickerCode | null; limitedUntil: number | null };

/** "in about 7 hours", for when the daily sticker limit lifts. */
function hoursUntil(at: number): string {
  const hours = Math.max(1, Math.ceil((at - Date.now()) / 3_600_000));
  return hours === 1 ? "in about an hour" : `in about ${hours} hours`;
}

// What the group expects. Must match STICKER_CODE_PREFIX in sticker-codes.ts
// (that file reads the disk, so it is not imported into the browser).
const CODE_PREFIX = "PASTEANDSAVE=";

function isStickerCode(value: unknown): value is StickerCode {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.code === "string" &&
    /^[0-9a-f]{10}$/.test(v.code) &&
    typeof v.invite === "string" &&
    v.invite.startsWith("https://chat.whatsapp.com/") &&
    typeof v.expiresAt === "number"
  );
}

const MAX_UPLOAD_MB = Math.round(STICKER_UPLOAD_MAX_BYTES / (1024 * 1024));

// When the length of a linked video is unknown, how far the start can go.
const UNKNOWN_LENGTH_RANGE = 300;

/**
 * The quality to fetch for a clip. A sticker is 512 pixels across, so the
 * smallest rendition at least 480 tall is plenty and the quickest to get;
 * a video with nothing that tall gets its best.
 */
function pickTier(tiers: VideoTier[]): VideoTier | null {
  if (tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => a.height - b.height);
  return sorted.find((t) => t.height >= 480) ?? sorted[sorted.length - 1];
}

/** 75.5 seconds as "1:15.5". */
function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  const whole = Math.floor(s);
  const tenth = Math.round((s - whole) * 10);
  const sec = tenth === 10 ? whole + 1 : whole;
  return `${m}:${String(sec).padStart(2, "0")}${tenth > 0 && tenth < 10 ? `.${tenth}` : ""}`;
}

/** "1:05", "65" or "1:02:03" as seconds, or null when it is not a time. */
function parseClock(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  // Every part after the first counts up to 59.
  if (nums.slice(1).some((n) => n >= 60)) return null;
  return nums.reduce((total, n) => total * 60 + n, 0);
}

function stageLabel(stage: Stage): string {
  switch (stage.kind) {
    case "uploading":
      return `Sending your video, ${Math.round(stage.percent)}%`;
    case "starting":
      return "Starting";
    case "downloading":
      return `Getting the video, ${Math.round(stage.percent)}%`;
    case "converting":
      return "Making your sticker";
    default:
      return "";
  }
}

const TAB =
  "rounded-lg px-4 py-2 text-sm font-semibold transition";
const TAB_ON = "bg-violet-600 text-white";
const TAB_OFF = "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/5";

export default function StickerMaker({ text: t }: { text: DownloaderText }) {
  // A video from the phone comes first: most people make a sticker from
  // something they already saved. A link is the second way in.
  const [source, setSource] = useState<Source>("file");

  // A link and what the lookup found behind it.
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<InfoResult | null>(null);

  // A video chosen from the device, played here from memory, never uploaded
  // until Make sticker is pressed.
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileDuration, setFileDuration] = useState<number | null>(null);
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopAtRef = useRef<number | null>(null);

  const [start, setStart] = useState(0);
  const [length, setLength] = useState(STICKER_DEFAULT_SECONDS);
  const [square, setSquare] = useState(true);
  // What is being typed in the start box; null shows the slider's time.
  const [startText, setStartText] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [askReview, setAskReview] = useState(false);
  // Whether the code was just copied, to say so on its button.
  const [copied, setCopied] = useState(false);
  const closeReview = useCallback(() => setAskReview(false), []);
  const sourceRef = useRef<EventSource | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const { gate, armDownload } = useAdGate();

  const busy =
    stage.kind === "uploading" ||
    stage.kind === "starting" ||
    stage.kind === "downloading" ||
    stage.kind === "converting";

  // The object URL holds the whole video in memory until it is let go.
  useEffect(() => {
    return () => {
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    };
  }, [fileUrl]);

  useEffect(() => {
    return () => {
      sourceRef.current?.close();
      xhrRef.current?.abort();
    };
  }, []);

  const duration = source === "link" ? (info?.duration ?? null) : fileDuration;
  const maxStart = duration ? Math.max(0, duration - STICKER_MIN_SECONDS) : UNKNOWN_LENGTH_RANGE;
  const end = duration ? Math.min(duration, start + length) : start + length;
  const ready = source === "link" ? info !== null : file !== null && fileDuration !== null;

  function resetClip() {
    setStart(0);
    setLength(STICKER_DEFAULT_SECONDS);
    setStage({ kind: "idle" });
  }

  function cancelRunning() {
    sourceRef.current?.close();
    sourceRef.current = null;
    xhrRef.current?.abort();
    xhrRef.current = null;
  }

  function switchSource(next: Source) {
    if (busy || next === source) return;
    setSource(next);
    setError(null);
    setStage({ kind: "idle" });
  }

  async function handlePaste() {
    try {
      const pasted = await navigator.clipboard.readText();
      if (pasted) setUrl(pasted);
    } catch {
      // Clipboard permission refused; the box still takes a normal paste.
    }
  }

  async function lookup(e: FormEvent) {
    e.preventDefault();
    const checked = checkUrl(url, t);
    if ("error" in checked) {
      setInfo(null);
      setError(checked.error);
      return;
    }
    cancelRunning();
    setUrl(checked.url);
    setLoading(true);
    setError(null);
    setInfo(null);
    resetClip();
    // The lookup and the ad gate run together, so the ad overlaps the wait.
    const infoPromise = postJson("/api/info", { url: checked.url });
    try {
      await gate();
      const res = await infoPromise;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(apiError(data, res.status, "en", t, t.genericError));
        return;
      }
      if (!Array.isArray(data.video) || data.video.length === 0) {
        setError("There is no video at that link to make a clip from. Try a link to a video, or choose one from your phone.");
        return;
      }
      setInfo(data);
      armDownload();
    } catch (err) {
      setError(networkErrorMessage(err, t));
    } finally {
      setLoading(false);
    }
  }

  function chooseFile(picked: File | undefined) {
    cancelRunning();
    setError(null);
    resetClip();
    setFileDuration(null);
    setFrame(null);
    if (!picked) {
      setFile(null);
      setFileUrl(null);
      return;
    }
    if (!picked.type.startsWith("video/") && !/\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i.test(picked.name)) {
      setFile(null);
      setFileUrl(null);
      setError("That file is not a video. Choose a video file.");
      return;
    }
    if (picked.size > STICKER_UPLOAD_MAX_BYTES) {
      setFile(null);
      setFileUrl(null);
      setError(`That video is larger than ${MAX_UPLOAD_MB} MB. Trim it on your phone first, or paste a link instead.`);
      return;
    }
    setFile(picked);
    setFileUrl(URL.createObjectURL(picked));
  }

  // Moving the start shows that frame, so the clip can be found by eye.
  function moveStart(value: number) {
    const next = Math.min(Math.max(0, value), maxStart);
    setStart(next);
    const video = videoRef.current;
    if (video && source === "file") {
      stopAtRef.current = null;
      video.pause();
      video.currentTime = next;
    }
  }

  function commitStartText() {
    if (startText === null) return;
    const parsed = parseClock(startText);
    if (parsed !== null) moveStart(parsed);
    setStartText(null);
  }

  function startHere() {
    const video = videoRef.current;
    if (!video) return;
    setStart(Math.min(Math.round(video.currentTime * 10) / 10, maxStart));
  }

  function playClip() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = start;
    stopAtRef.current = start + length;
    void video.play().catch(() => {});
  }

  function watchJob(jobId: string) {
    const events = new EventSource(`/api/jobs/${jobId}/events`);
    sourceRef.current = events;
    let finished = false;
    events.onmessage = (ev) => {
      let payload: { status?: string; percent?: number; error?: string; sticker?: unknown; stickerLimitedUntil?: unknown };
      try {
        payload = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (payload.status === "error") {
        finished = true;
        events.close();
        setStage({ kind: "error", message: payload.error || t.jobFailed });
        return;
      }
      if (payload.status === "done") {
        finished = true;
        events.close();
        const sticker = isStickerCode(payload.sticker) ? payload.sticker : null;
        setCopied(false);
        // With a code, the sticker comes from the group, and the MP4 is there
        // to save if they want it. Without one, the MP4 is the result.
        if (!sticker) window.location.href = `/api/jobs/${jobId}/file`;
        const limitedUntil = typeof payload.stickerLimitedUntil === "number" ? payload.stickerLimitedUntil : null;
        setStage({ kind: "done", jobId, sticker, limitedUntil });
        // After the result is in front of them, so the prompt never stands
        // between a visitor and their sticker.
        if (takeReviewTurn(browserStore())) setTimeout(() => setAskReview(true), sticker ? 20_000 : 1500);
        return;
      }
      const percent = payload.percent ?? 0;
      setStage(
        payload.status === "downloading"
          ? { kind: "downloading", percent }
          : payload.status === "converting"
            ? { kind: "converting", percent }
            : { kind: "starting", percent },
      );
    };
    events.onerror = () => {
      events.close();
      if (!finished) setStage({ kind: "error", message: t.serverUnreachable });
    };
  }

  async function makeFromLink() {
    if (!info) return;
    const tier = pickTier(info.video);
    if (!tier) return;
    setStage({ kind: "starting", percent: 0 });
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          mode: "video",
          formatId: tier.formatId,
          hasAudio: tier.hasAudio,
          title: info.title || "clip",
          clip: { start, length, square },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.jobId !== "string") {
        setStage({ kind: "error", message: apiError(data, res.status, "en", t, t.startFailed) });
        return;
      }
      watchJob(data.jobId);
    } catch {
      setStage({ kind: "error", message: t.serverUnreachable });
    }
  }

  function makeFromFile() {
    if (!file) return;
    setStage({ kind: "uploading", percent: 0 });
    const params = new URLSearchParams({
      start: String(start),
      length: String(length),
      square: square ? "1" : "0",
      name: file.name,
    });
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", `/api/sticker/upload?${params}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setStage({ kind: "uploading", percent: (e.loaded / e.total) * 100 });
    };
    xhr.onload = () => {
      xhrRef.current = null;
      let data: { jobId?: unknown; error?: unknown; code?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // An answer that is not JSON is reported by its status below.
      }
      if (xhr.status !== 200 || typeof data.jobId !== "string") {
        setStage({ kind: "error", message: apiError(data, xhr.status, "en", t, t.startFailed) });
        return;
      }
      setStage({ kind: "converting", percent: 0 });
      watchJob(data.jobId);
    };
    xhr.onerror = () => {
      xhrRef.current = null;
      setStage({ kind: "error", message: t.serverUnreachable });
    };
    xhr.send(file);
  }

  function makeClip() {
    if (busy || !ready) return;
    setError(null);
    // Gate resolves at once if the interstitial was shown a moment ago.
    void gate().then(() => (source === "link" ? makeFromLink() : makeFromFile()));
  }

  function startOver() {
    cancelRunning();
    setStage({ kind: "idle" });
    setError(null);
    if (source === "link") {
      setInfo(null);
      setUrl("");
    } else {
      chooseFile(undefined);
    }
    setStart(0);
    setLength(STICKER_DEFAULT_SECONDS);
  }

  /**
   * Puts the code on the clipboard. Where the browser refuses, the code is
   * selected instead, so a long press copies it.
   */
  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(CODE_PREFIX + code);
      setCopied(true);
    } catch {
      setCopied(false);
      const el = document.getElementById("sticker-code");
      const selection = window.getSelection();
      if (el && selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }

  // The part of the picture that becomes the sticker, drawn over the preview.
  const landscape = frame ? frame.w >= frame.h : true;

  return (
    <div className="mx-auto max-w-2xl px-4">
      <div className="glass-strong glass-sheen rounded-2xl p-3">
        <div role="tablist" aria-label="Where the video comes from" className="flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={source === "file"}
            onClick={() => switchSource("file")}
            disabled={busy}
            className={`${TAB} ${source === "file" ? TAB_ON : TAB_OFF}`}
          >
            Video from your phone
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={source === "link"}
            onClick={() => switchSource("link")}
            disabled={busy}
            className={`${TAB} ${source === "link" ? TAB_ON : TAB_OFF}`}
          >
            Paste a link
          </button>
        </div>

        {source === "link" ? (
          <form onSubmit={lookup} className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              type="text"
              dir="ltr"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="Paste a TikTok, Reel, YouTube or Facebook link"
              aria-label="Video link"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "sticker-error" : undefined}
              className="w-full min-w-0 flex-1 rounded-xl border border-black/10 bg-white/70 px-4 py-3 text-base outline-none focus:border-violet-500 sm:text-sm dark:border-white/10 dark:bg-black/30 dark:text-white dark:placeholder:text-neutral-400"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePaste}
                className="rounded-xl border border-black/10 px-4 py-3 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
              >
                {t.paste}
              </button>
              <button
                type="submit"
                disabled={loading || busy}
                aria-busy={loading}
                className="flex-1 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
              >
                {loading ? "Reading the link" : "Find video"}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-3">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-black/15 bg-white/50 px-4 py-6 text-center hover:border-violet-500 dark:border-white/15 dark:bg-black/20">
              <span className="text-sm font-semibold text-violet-700 dark:text-violet-300">
                {file ? "Choose another video" : "Choose video"}
              </span>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {file ? file.name : `MP4, MOV or WEBM, up to ${MAX_UPLOAD_MB} MB`}
              </span>
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                disabled={busy}
                onChange={(e) => chooseFile(e.target.files?.[0])}
              />
            </label>
          </div>
        )}
      </div>

      {error && (
        <p
          id="sticker-error"
          role="alert"
          className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </p>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {loading ? "Reading the link" : busy ? stageLabel(stage) : stage.kind === "done" ? "Your sticker is ready" : ""}
      </p>

      {source === "link" && info && (
        <div className="glass glass-hairline mt-6 flex gap-4 rounded-2xl p-4">
          {info.thumbnail && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={info.thumbnail} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 font-medium text-neutral-900 dark:text-white">{info.title}</p>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {[info.uploader, formatDuration(info.duration)].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
      )}

      {source === "file" && fileUrl && (
        <div className="glass glass-hairline mt-6 overflow-hidden rounded-2xl p-3">
          <div className="relative mx-auto max-h-[60vh] w-fit overflow-hidden rounded-xl bg-black">
            <video
              ref={videoRef}
              src={fileUrl}
              controls
              playsInline
              preload="metadata"
              className="block max-h-[60vh] w-auto max-w-full"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setFileDuration(Number.isFinite(v.duration) ? v.duration : null);
                setFrame({ w: v.videoWidth, h: v.videoHeight });
                if (!Number.isFinite(v.duration)) {
                  setError("This video could not be read here. Try another video, or save it again on your phone first.");
                }
              }}
              onTimeUpdate={(e) => {
                const stopAt = stopAtRef.current;
                if (stopAt !== null && e.currentTarget.currentTime >= stopAt) {
                  stopAtRef.current = null;
                  e.currentTarget.pause();
                }
              }}
              onError={() => setError("This video could not be played here. It can still be sent, but check the start time carefully.")}
            />
            {square && frame && (
              // Darkens what the square crop will cut away.
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute left-1/2 top-1/2 aspect-square -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-white/90 ${
                  landscape ? "h-full" : "w-full"
                }`}
                style={{ boxShadow: "0 0 0 100vmax rgba(0,0,0,0.45)" }}
              />
            )}
          </div>
        </div>
      )}

      {ready && (
        <div className="glass glass-hairline mt-4 rounded-2xl p-4">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="sticker-start" className="text-sm font-medium text-neutral-900 dark:text-white">
              Start
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              aria-label="Start time, in minutes and seconds"
              value={startText ?? clock(start)}
              onChange={(e) => setStartText(e.target.value)}
              onBlur={commitStartText}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              disabled={busy}
              className="w-24 rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-end text-base tabular-nums text-neutral-800 outline-none focus:border-violet-500 sm:text-sm dark:border-white/10 dark:bg-black/30 dark:text-neutral-100"
            />
          </div>
          <input
            id="sticker-start"
            type="range"
            min={0}
            max={maxStart}
            step={0.1}
            value={Math.min(start, maxStart)}
            onChange={(e) => moveStart(Number(e.target.value))}
            disabled={busy}
            aria-valuetext={clock(start)}
            className="mt-2 w-full accent-violet-600"
          />
          {source === "link" && (
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Watch the video in its app, note when your moment starts, and type that time in the box, like 1:05.
            </p>
          )}
          {source === "file" && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={startHere}
                disabled={busy}
                className="rounded-lg border border-black/10 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
              >
                Start where the video is paused
              </button>
              <button
                type="button"
                onClick={playClip}
                disabled={busy}
                className="rounded-lg border border-black/10 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
              >
                Play the clip
              </button>
            </div>
          )}

          <div className="mt-5 flex items-baseline justify-between gap-3">
            <label htmlFor="sticker-length" className="text-sm font-medium text-neutral-900 dark:text-white">
              Length
            </label>
            <span className="text-sm tabular-nums text-neutral-600 dark:text-neutral-300">
              {length} s, ends at {clock(end)}
            </span>
          </div>
          <input
            id="sticker-length"
            type="range"
            min={STICKER_MIN_SECONDS}
            max={STICKER_MAX_SECONDS}
            step={0.5}
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
            disabled={busy}
            aria-valuetext={`${length} seconds`}
            className="mt-2 w-full accent-violet-600"
          />

          <label className="mt-5 flex items-start gap-3 text-sm text-neutral-800 dark:text-neutral-200">
            <input
              type="checkbox"
              checked={square}
              onChange={(e) => setSquare(e.target.checked)}
              disabled={busy}
              className="mt-0.5 h-4 w-4 accent-violet-600"
            />
            <span>
              Square crop
              <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                Keeps the middle of the picture, the shape of a sticker. Turn it off to keep the whole picture.
              </span>
            </span>
          </label>

          {stage.kind === "done" && stage.sticker ? (
            <div className="mt-5 rounded-xl bg-violet-50 p-4 text-sm text-neutral-800 dark:bg-violet-900/25 dark:text-neutral-100">
              <p className="font-semibold">Your sticker is ready. Get it on WhatsApp in two steps.</p>
              <ol className="mt-3 space-y-4">
                <li>
                  <p>
                    <span className="font-semibold">1.</span> Copy this code.
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyCode(stage.sticker!.code)}
                    className="mt-2 flex w-full items-center justify-between gap-3 rounded-lg border border-violet-300 bg-white px-3 py-2.5 text-start hover:border-violet-500 dark:border-violet-400/40 dark:bg-neutral-900"
                  >
                    <span id="sticker-code" className="select-all break-all font-mono text-sm text-neutral-900 dark:text-white">
                      {CODE_PREFIX}
                      {stage.sticker.code}
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-violet-700 dark:text-violet-300">
                      {copied ? "Copied" : "Copy"}
                    </span>
                  </button>
                </li>
                <li>
                  <p>
                    <span className="font-semibold">2.</span> Open our WhatsApp group, join it if this is your first
                    time, then paste the code as a message and send it.
                  </p>
                  <a
                    href={stage.sticker.invite}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void copyCode(stage.sticker!.code)}
                    className="mt-2 inline-block rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700"
                  >
                    Open the WhatsApp group
                  </a>
                </li>
              </ol>
              <p className="mt-4 text-xs text-neutral-600 dark:text-neutral-300">
                Our bot answers in the group with your sticker, sound included, within a few seconds. Tap it and add it
                to your favourites to keep it. The code works once, for one hour, and you can make 5 stickers a day.
                Stickers are posted in the group, so other members can see them.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={`/api/jobs/${stage.jobId}/file`}
                  className="rounded-lg border border-black/10 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-white dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5"
                >
                  Save the clip as MP4
                </a>
                <button
                  type="button"
                  onClick={() => setStage({ kind: "idle" })}
                  className="rounded-lg border border-black/10 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-white dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5"
                >
                  Make another from this video
                </button>
                <button
                  type="button"
                  onClick={startOver}
                  className="rounded-lg border border-black/10 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-white dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5"
                >
                  Start over
                </button>
              </div>
            </div>
          ) : stage.kind === "done" ? (
            <div className="mt-5 rounded-xl bg-violet-50 p-4 text-sm text-neutral-800 dark:bg-violet-900/25 dark:text-neutral-100">
              {stage.limitedUntil && (
                <p className="mb-3 rounded-lg bg-white px-3 py-2 dark:bg-neutral-900">
                  You have made 5 WhatsApp stickers today, the daily limit. You can make more {hoursUntil(stage.limitedUntil)}.
                  Until then your clip saves as an MP4 that you can turn into a sticker yourself.
                </p>
              )}
              <p className="font-semibold">Your clip is saving to your phone.</p>
              <ol className="mt-2 list-decimal space-y-1 ps-5">
                <li>Open WhatsApp and any chat.</li>
                <li>Tap the sticker button, then Create, and choose the clip.</li>
                <li>Tap the sound button at the top, keep the sound, and send.</li>
              </ol>
              <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-300">
                No Create or sound button? See <a href="#beta" className="font-medium underline">joining the beta</a>.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStage({ kind: "idle" })}
                  className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700"
                >
                  Make another from this video
                </button>
                <button
                  type="button"
                  onClick={startOver}
                  className="rounded-lg border border-black/10 px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-white dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5"
                >
                  Start over
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5">
              <button
                type="button"
                onClick={makeClip}
                disabled={busy}
                aria-busy={busy}
                className="relative w-full overflow-hidden rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-wait"
              >
                {busy && "percent" in stage && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 start-0 bg-violet-800/60 transition-all"
                    style={{ width: `${stage.kind === "converting" ? 100 : stage.percent}%` }}
                  />
                )}
                <span className="relative">{busy ? stageLabel(stage) : "Make sticker"}</span>
              </button>
              {stage.kind === "error" && (
                <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
                  {stage.message}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <DownloadWait active={busy} />

      {askReview && <ReviewPrompt onClose={closeReview} text={t.review} />}
    </div>
  );
}
