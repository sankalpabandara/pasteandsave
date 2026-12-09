"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useAdGate } from "@/components/ads/AdProvider";
import DownloadWait from "@/components/ads/DownloadWait";
import ReviewPrompt from "@/components/ReviewPrompt";
import { StickerIcon, type StickerIconName } from "@/components/StickerIcons";
import { CARD, NUMBER, PRIMARY, ROW, ROW_ICON, SECONDARY, SPINNER } from "@/components/sticker-styles";
import VoiceDub, { uploadVoice, type DubValue, type SoundMode } from "@/components/VoiceDub";
import { browserStore, takeReviewTurn } from "@/lib/review";
import { canRecordClips, recordClip, routeSound, worthRecording, type SoundRoute } from "@/lib/clip-recorder";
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
  | { kind: "cutting" | "uploading" | "starting" | "downloading" | "converting"; percent: number }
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
    case "cutting":
      return `Cutting your clip, ${Math.round(stage.percent)}%`;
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


const SOURCES: { id: Source; label: string; icon: StickerIconName }[] = [
  { id: "file", label: "Video from your phone", icon: "video" },
  { id: "link", label: "Paste a link", icon: "link" },
];

/** How far along a slider is, for the green part of its track. */
function fill(value: number, min: number, max: number): CSSProperties {
  const share = max > min ? (Math.min(Math.max(value, min), max) - min) / (max - min) : 0;
  return { "--fill": `${(share * 100).toFixed(1)}%` } as CSSProperties;
}

export default function StickerMaker({
  text: t,
  initialSound = "original",
}: {
  text: DownloaderText;
  /** "dub" opens with Your voice selected, for the page about dubbing. */
  initialSound?: SoundMode;
}) {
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
  // Where the square sits on a video from the phone, from 0 (top or left) to
  // 1 (bottom or right). The visitor drags it over the part they want.
  const [cropAt, setCropAt] = useState(0.5);
  const dragRef = useRef<{ from: number; at: number; span: number; moved: boolean } | null>(null);
  // What is being typed in the start box; null shows the slider's time.
  const [startText, setStartText] = useState<string | null>(null);

  // The clip's own sound, or the visitor's voice dubbed over it.
  const [soundMode, setSoundMode] = useState<SoundMode>(initialSound);
  const [dub, setDub] = useState<DubValue | null>(null);
  const [keepOriginal, setKeepOriginal] = useState(false);
  // True while a voice is being recorded or sent: the rest of the tool waits.
  const [dubActive, setDubActive] = useState(false);
  // The id of the voice last used. A voice works once, so a second sticker
  // from the same recording sends it again first.
  const usedDub = useRef<string | null>(null);
  // Whether our WhatsApp bot is up; null until the page has asked.
  const [botReady, setBotReady] = useState<boolean | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [askReview, setAskReview] = useState(false);
  // Whether the code was just copied, to say so on its button.
  const [copied, setCopied] = useState(false);
  const closeReview = useCallback(() => setAskReview(false), []);
  const sourceRef = useRef<EventSource | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const { gate, armDownload } = useAdGate();

  // The preview's sound, routed so a clip can be recorded with it.
  const soundRef = useRef<SoundRoute | null>(null);
  // Counts up whenever running work is cancelled, so a recording that
  // finishes after the visitor moved on is not sent.
  const runRef = useRef(0);

  const busy =
    stage.kind === "cutting" ||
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
    let live = true;
    fetch("/api/sticker/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ready?: unknown } | null) => {
        if (live && data && typeof data.ready === "boolean") setBotReady(data.ready);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      sourceRef.current?.close();
      xhrRef.current?.abort();
      void soundRef.current?.context.close().catch(() => {});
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
    runRef.current += 1;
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
    setCropAt(0.5);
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
        // to save if they want it. Without one, the MP4 is the result, and the
        // page offers it as a button. It is not saved on its own: that looked
        // like the sticker was never made.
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

  async function makeFromLink(voice?: string) {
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
          clip: { start, length, square, ...(voice ? { dub: voice, keepOriginal } : {}) },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.jobId !== "string") {
        if (data?.code === "DUB_EXPIRED") setDub(null);
        setStage({ kind: "error", message: apiError(data, res.status, "en", t, t.startFailed) });
        return;
      }
      watchJob(data.jobId);
    } catch {
      setStage({ kind: "error", message: t.serverUnreachable });
    }
  }

  /**
   * A big video has its clip cut here first, so only those seconds are sent
   * (about 1 MB instead of the whole file). Anything that goes wrong on the
   * way sends the whole file, as before.
   */
  async function makeFromFile(route: SoundRoute | null, voice?: string) {
    const dubbed: Record<string, string> = voice ? { dub: voice, keep: keepOriginal ? "1" : "0" } : {};
    if (!file) return;
    const run = runRef.current;
    if (route) {
      setStage({ kind: "cutting", percent: 0 });
      stopAtRef.current = null;
      let shown = -1;
      const clip = await recordClip({
        route,
        start,
        length,
        square,
        cropAt,
        name: file.name,
        // The clip's own sound is not needed when a voice replaces it.
        needSound: !voice,
        onProgress: (share) => {
          // In steps of 5%, so the page is not drawn again on every frame.
          const step = Math.floor(share * 20) * 5;
          if (step !== shown) {
            shown = step;
            setStage({ kind: "cutting", percent: step });
          }
        },
      });
      if (run !== runRef.current) return;
      // The recording starts where the clip starts and is already the shape
      // of the sticker, so the server only makes the sticker from it.
      if (clip) return send(clip.file, { start: "0", length: String(length), square: square ? "1" : "0", ...dubbed });
    }
    send(file, {
      start: String(start),
      length: String(length),
      square: square ? "1" : "0",
      crop: String(Math.round(cropAt * 1000) / 1000),
      ...dubbed,
    });
  }

  function send(body: File, clip: Record<string, string>) {
    if (!file) return;
    setStage({ kind: "uploading", percent: 0 });
    const params = new URLSearchParams({ ...clip, name: file.name });
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", `/api/sticker/upload?${params}`);
    xhr.setRequestHeader("Content-Type", body.type || "application/octet-stream");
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
        if (data.code === "DUB_EXPIRED") setDub(null);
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
    xhr.send(body);
  }

  /**
   * The id of the voice to put on this sticker. One that was used already, or
   * that has waited too long, is sent again first. null after saying why not.
   */
  async function voiceId(): Promise<string | null> {
    if (!dub) return null;
    const stale = usedDub.current === dub.id || Date.now() - dub.at > 8 * 60_000;
    let id = dub.id;
    if (stale) {
      setStage({ kind: "starting", percent: 0 });
      const again = await uploadVoice(dub.blob);
      if ("error" in again) {
        setStage({ kind: "error", message: again.error });
        return null;
      }
      id = again.id;
      setDub({ ...dub, id, at: Date.now() });
    }
    usedDub.current = id;
    return id;
  }

  function makeClip() {
    if (busy || dubActive || !ready) return;
    setError(null);
    if (soundMode === "dub" && !dub) {
      setError("Record your voice or choose an audio file first. Or switch the sound back to the clip's own.");
      return;
    }
    // Routed here, inside the tap, because phones only start sound in one.
    const video = videoRef.current;
    const route =
      source === "file" && file && video && canRecordClips() && worthRecording(file.size, length)
        ? routeSound(video, soundRef.current)
        : null;
    if (route) soundRef.current = route;
    // Gate resolves at once if the interstitial was shown a moment ago.
    void gate().then(async () => {
      const voice = soundMode === "dub" ? await voiceId() : undefined;
      if (voice === null) return;
      return source === "link" ? makeFromLink(voice) : makeFromFile(route, voice);
    });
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
    setSoundMode(initialSound);
    setDub(null);
    setKeepOriginal(false);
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
  // On a tall video the square slides up and down, on a wide one sideways.
  const landscape = frame ? frame.w >= frame.h : true;
  const cropShare = frame && frame.w > 0 && frame.h > 0 ? Math.min(frame.w, frame.h) / Math.max(frame.w, frame.h) : 1;
  const canMoveCrop = source === "file" && cropShare < 0.98 && !busy;
  const cropOffset = `${((1 - cropShare) * cropAt * 100).toFixed(2)}%`;

  // Dragging the square: how far the finger moved, as a share of how far the
  // square can travel. A tap that does not move plays or pauses the video,
  // since the square covers part of it.
  function cropDown(e: ReactPointerEvent<HTMLDivElement>) {
    const area = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!area) return;
    dragRef.current = {
      from: landscape ? e.clientX : e.clientY,
      at: cropAt,
      span: (landscape ? area.width : area.height) * (1 - cropShare),
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function cropMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const moved = (landscape ? e.clientX : e.clientY) - drag.from;
    if (Math.abs(moved) > 4) drag.moved = true;
    if (drag.moved && drag.span > 0) setCropAt(Math.min(1, Math.max(0, drag.at + moved / drag.span)));
  }

  function cropUp() {
    const drag = dragRef.current;
    dragRef.current = null;
    const video = videoRef.current;
    if (!drag || drag.moved || !video) return;
    stopAtRef.current = null;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  }

  function cropKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowUp: -0.05, ArrowLeft: -0.05, ArrowDown: 0.05, ArrowRight: 0.05 };
    const next = e.key in steps ? cropAt + steps[e.key] : e.key === "Home" ? 0 : e.key === "End" ? 1 : null;
    if (next === null) return;
    e.preventDefault();
    setCropAt(Math.min(1, Math.max(0, Math.round(next * 100) / 100)));
  }

  return (
    <div className="mx-auto max-w-xl px-4">
      <div className={`${CARD} overflow-hidden`}>
        <div role="tablist" aria-label="Where the video comes from" className="grid grid-cols-2 border-b border-(--wa-line)">
          {SOURCES.map((s) => {
            const on = source === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                id={`sticker-tab-${s.id}`}
                aria-selected={on}
                aria-controls="sticker-source"
                onClick={() => switchSource(s.id)}
                disabled={busy}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-1 px-2 py-2 text-sm font-semibold transition-colors sm:min-h-13 sm:flex-row sm:gap-2 sm:text-[15px] ${
                  on ? "text-(--wa-accent)" : "text-(--wa-muted) hover:bg-(--wa-raised)"
                }`}
              >
                <StickerIcon name={s.icon} />
                {s.label}
                {on && (
                  <span aria-hidden="true" className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-(--wa-accent)" />
                )}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id="sticker-source" aria-labelledby={`sticker-tab-${source}`} className="p-4 sm:p-5">
          {source === "link" ? (
            <form onSubmit={lookup}>
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    type="text"
                    dir="ltr"
                    inputMode="url"
                    autoComplete="url"
                    spellCheck={false}
                    placeholder="Paste a video link"
                    aria-label="Video link"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "sticker-error" : "sticker-link-help"}
                    className="h-12 w-full rounded-full border border-(--wa-line) bg-(--wa-raised) ps-4 pe-22 text-base text-(--wa-ink) placeholder:text-(--wa-muted) focus:border-(--wa-accent)"
                  />
                  <button
                    type="button"
                    onClick={handlePaste}
                    className="absolute inset-y-1.5 end-1.5 rounded-full bg-(--wa-panel) px-3 text-sm font-semibold text-(--wa-accent) shadow-(--wa-shadow)"
                  >
                    {t.paste}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={loading || busy}
                  aria-busy={loading}
                  aria-label="Find video"
                  className="grid size-12 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-(--wa-on-accent) transition-colors hover:bg-(--wa-accent-hover) disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? <span aria-hidden="true" className={SPINNER} /> : <StickerIcon name="send" />}
                </button>
              </div>
              <p id="sticker-link-help" className="mt-2 px-4 text-sm text-(--wa-muted)">
                {loading ? "Reading the link" : "TikTok, Instagram, Facebook, YouTube, X and more"}
              </p>
            </form>
          ) : file ? (
            <div className="flex items-center gap-3 rounded-xl border border-(--wa-line) p-3">
              <StickerIcon name="video" className="size-6 shrink-0 text-(--wa-muted)" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{file.name}</p>
                <p className="text-sm text-(--wa-muted)">{(file.size / (1024 * 1024)).toFixed(1)} MB</p>
              </div>
              <label
                className={`${SECONDARY} shrink-0 cursor-pointer has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-(--wa-accent) ${
                  busy ? "pointer-events-none opacity-60" : ""
                }`}
              >
                Change
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => chooseFile(e.target.files?.[0])}
                />
              </label>
            </div>
          ) : (
            <>
              <label
                className={`${PRIMARY} min-h-13 cursor-pointer has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-(--wa-accent)`}
              >
                <StickerIcon name="video" />
                Choose video
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => chooseFile(e.target.files?.[0])}
                />
              </label>
              <p className="mt-2 text-center text-sm text-(--wa-muted)">MP4, MOV or WEBM, up to {MAX_UPLOAD_MB} MB</p>
            </>
          )}
        </div>
      </div>

      {error && (
        <p
          id="sticker-error"
          role="alert"
          className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/60 dark:text-red-200"
        >
          {error}
        </p>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {loading ? "Reading the link" : busy ? stageLabel(stage) : stage.kind === "done" ? "Your sticker is ready" : ""}
      </p>

      {source === "link" && info && (
        <div className={`${CARD} mt-3 flex gap-3 p-3`}>
          {info.thumbnail && (
            <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={info.thumbnail} alt="" className="size-full object-cover" />
              {info.duration ? (
                <span className="absolute bottom-1 start-1 flex items-center gap-0.5 rounded bg-black/65 px-1 text-xs font-medium tabular-nums text-white">
                  <StickerIcon name="play" className="size-3" />
                  {formatDuration(info.duration)}
                </span>
              ) : null}
            </div>
          )}
          <div className="min-w-0 flex-1 py-0.5">
            <p className="line-clamp-2 font-semibold">{info.title}</p>
            <p className="mt-1 truncate text-sm text-(--wa-muted)">
              {[info.uploader, info.thumbnail ? "" : formatDuration(info.duration)].filter(Boolean).join(", ")}
            </p>
          </div>
        </div>
      )}

      {source === "file" && fileUrl && (
        <div className={`${CARD} mt-3 overflow-hidden p-2`}>
          <div className="relative mx-auto max-h-[60vh] w-fit overflow-hidden rounded-xl bg-black">
            <video
              ref={videoRef}
              src={fileUrl}
              controls={stage.kind !== "cutting"}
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
              onPlay={() => {
                // A phone can put the sound to sleep after the screen locks;
                // the preview's sound runs through it once a clip was cut.
                if (soundRef.current?.context.state === "suspended") void soundRef.current.context.resume().catch(() => {});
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
              // The square that becomes the sticker. Its shadow darkens what
              // the crop cuts away.
              <div
                role={canMoveCrop ? "slider" : undefined}
                tabIndex={canMoveCrop ? 0 : undefined}
                aria-hidden={canMoveCrop ? undefined : true}
                aria-label={canMoveCrop ? "Part of the picture the sticker shows" : undefined}
                aria-orientation={canMoveCrop ? (landscape ? "horizontal" : "vertical") : undefined}
                aria-valuemin={canMoveCrop ? 0 : undefined}
                aria-valuemax={canMoveCrop ? 100 : undefined}
                aria-valuenow={canMoveCrop ? Math.round(cropAt * 100) : undefined}
                aria-valuetext={
                  canMoveCrop ? `${Math.round(cropAt * 100)}% from the ${landscape ? "left" : "top"}` : undefined
                }
                onPointerDown={canMoveCrop ? cropDown : undefined}
                onPointerMove={canMoveCrop ? cropMove : undefined}
                onPointerUp={canMoveCrop ? cropUp : undefined}
                onPointerCancel={() => (dragRef.current = null)}
                onKeyDown={canMoveCrop ? cropKey : undefined}
                className={`absolute aspect-square select-none rounded-sm border-2 border-white/90 ${
                  landscape ? "top-0 h-full" : "left-0 w-full"
                } ${
                  canMoveCrop
                    ? `cursor-grab active:cursor-grabbing ${landscape ? "touch-pan-y" : "touch-pan-x"}`
                    : "pointer-events-none"
                }`}
                style={{ boxShadow: "0 0 0 100vmax rgba(0,0,0,0.45)", [landscape ? "left" : "top"]: cropOffset }}
              >
                {canMoveCrop && (
                  <span className="pointer-events-none absolute left-1/2 top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white">
                    <StickerIcon name="drag" className={`size-6 ${landscape ? "rotate-90" : ""}`} />
                  </span>
                )}
              </div>
            )}
          </div>
          {square && frame && cropShare < 0.98 && (
            <p className="px-2 pb-1 pt-2.5 text-center text-sm text-(--wa-muted)">
              Drag the square over the part you want in your sticker.
            </p>
          )}
        </div>
      )}

      {ready && (
        <div className={`${CARD} mt-3 p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sticker-start" className="font-semibold">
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
              className="h-11 w-24 rounded-lg border border-(--wa-line) bg-(--wa-raised) px-3 text-end text-base tabular-nums text-(--wa-ink) focus:border-(--wa-accent)"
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
            className="wa-range mt-1"
            style={fill(start, 0, maxStart)}
          />
          {source === "link" && (
            <p className="text-sm text-(--wa-muted)">
              Watch the video in its app, note when your moment starts, and type that time in the box, like 1:05.
            </p>
          )}
          {source === "file" && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={startHere} disabled={busy} className={SECONDARY}>
                Start where paused
              </button>
              <button type="button" onClick={playClip} disabled={busy} className={SECONDARY}>
                <StickerIcon name="play" className="size-4" />
                Play the clip
              </button>
            </div>
          )}

          <div className="mt-5 border-t border-(--wa-line) pt-4">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="sticker-length" className="font-semibold">
                Length
              </label>
              <span className="text-sm tabular-nums text-(--wa-muted)">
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
              className="wa-range mt-1"
              style={fill(length, STICKER_MIN_SECONDS, STICKER_MAX_SECONDS)}
            />
          </div>

          <div className="mt-4 border-t border-(--wa-line) pb-4 pt-4">
            <VoiceDub
              videoRef={videoRef}
              hasPicture={source === "file" && fileUrl !== null}
              start={start}
              length={length}
              disabled={busy}
              mode={soundMode}
              onMode={setSoundMode}
              dub={dub}
              onDub={setDub}
              keepOriginal={keepOriginal}
              onKeepOriginal={setKeepOriginal}
              onActive={setDubActive}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-4 border-t border-(--wa-line) pt-4">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Square crop</span>
              <span className="mt-0.5 block text-sm text-(--wa-muted)">
                {source === "file"
                  ? "Keeps the square marked on the video, the shape of a sticker. Turn it off to keep the whole picture."
                  : "Keeps the middle of the picture, the shape of a sticker. Turn it off to keep the whole picture."}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={square}
              onChange={(e) => setSquare(e.target.checked)}
              disabled={busy}
              className="wa-switch"
            />
          </label>

          {stage.kind === "done" && stage.sticker ? (
            <div className="wa-arrive mt-5 border-t border-(--wa-line) pt-5">
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-(--wa-on-accent)">
                  <StickerIcon name="check" className="size-6" />
                </span>
                <div>
                  <p className="text-lg font-bold leading-tight">Your sticker is ready</p>
                  <p className="text-sm text-(--wa-muted)">Get it on WhatsApp in two steps.</p>
                </div>
              </div>

              <ol className="mt-5 space-y-5">
                <li>
                  <p className="flex items-center gap-3 font-semibold">
                    <span aria-hidden="true" className={NUMBER}>
                      1
                    </span>
                    Copy this code
                  </p>
                  {/* Drawn as the message they are about to send, with the
                      copy button where a sent message shows its time. */}
                  <button
                    type="button"
                    onClick={() => void copyCode(stage.sticker!.code)}
                    className="wa-out ms-auto mt-3 me-2 block w-[calc(100%-0.5rem)] px-3 pb-1.5 pt-2.5 text-start text-(--wa-ink)"
                  >
                    <span id="sticker-code" className="block select-all break-all font-mono text-[15px] sm:text-base">
                      {CODE_PREFIX}
                      {stage.sticker.code}
                    </span>
                    <span className="mt-1 flex min-h-7 items-center justify-end gap-1 text-sm font-semibold">
                      <StickerIcon name={copied ? "check" : "copy"} className="size-4" />
                      {copied ? "Copied" : "Tap to copy"}
                    </span>
                  </button>
                </li>
                <li>
                  <p className="flex items-center gap-3 font-semibold">
                    <span aria-hidden="true" className={NUMBER}>
                      2
                    </span>
                    Send it in our WhatsApp group
                  </p>
                  <div>
                    <p className="mt-2 text-sm text-(--wa-muted)">
                      Join the group if this is your first time, then paste the code as a message and send it.
                    </p>
                    <a
                      href={stage.sticker.invite}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void copyCode(stage.sticker!.code)}
                      className={`${PRIMARY} mt-3`}
                    >
                      <StickerIcon name="chat" />
                      Open the WhatsApp group
                    </a>
                  </div>
                </li>
              </ol>

              <p className="mt-5 rounded-xl bg-(--wa-raised) px-4 py-3 text-sm text-(--wa-muted)">
                Our bot answers in the group with your sticker, sound included, within a few seconds. Tap it and add it
                to your favourites to keep it. The code works once, for one hour, and you can make 5 stickers a day.
                Stickers are posted in the group, so other members can see them.
              </p>
              <div className="mt-4 divide-y divide-(--wa-line) border-y border-(--wa-line)">
                <a href={`/api/jobs/${stage.jobId}/file`} className={ROW}>
                  <StickerIcon name="download" className={ROW_ICON} />
                  Save the clip as MP4
                </a>
                <button type="button" onClick={() => setStage({ kind: "idle" })} className={ROW}>
                  <StickerIcon name="again" className={ROW_ICON} />
                  Make another from this video
                </button>
                <button type="button" onClick={startOver} className={ROW}>
                  <StickerIcon name="close" className={ROW_ICON} />
                  Start over
                </button>
              </div>
            </div>
          ) : stage.kind === "done" ? (
            <div className="wa-arrive mt-5 border-t border-(--wa-line) pt-5">
              {stage.limitedUntil && (
                <p className="mb-4 rounded-xl bg-(--wa-raised) px-4 py-3 text-sm">
                  You have made 5 WhatsApp stickers today, the daily limit. You can make more {hoursUntil(stage.limitedUntil)}.
                  Until then your clip saves as an MP4 that you can turn into a sticker yourself.
                </p>
              )}
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-(--wa-on-accent)">
                  <StickerIcon name="check" className="size-6" />
                </span>
                <p className="text-lg font-bold leading-tight">Your clip is ready</p>
              </div>
              {!stage.limitedUntil && (
                <p className="mt-3 rounded-xl bg-(--wa-raised) px-4 py-3 text-sm text-(--wa-muted)">
                  Our WhatsApp helper is not answering right now, so there is no code this time. Save the clip and
                  turn it into a sticker in WhatsApp in three steps.
                </p>
              )}
              <a href={`/api/jobs/${stage.jobId}/file`} className={`${PRIMARY} mt-4`}>
                <StickerIcon name="download" />
                Save the clip as MP4
              </a>
              <ol className="mt-4 space-y-3">
                {[
                  "Open WhatsApp and any chat.",
                  "Tap the sticker button, then Create, and choose the clip.",
                  "Tap the sound button at the top, keep the sound, and send.",
                ].map((step, i) => (
                  <li key={step} className="flex items-center gap-3">
                    <span aria-hidden="true" className={NUMBER}>
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-sm text-(--wa-muted)">
                No Create or sound button? See{" "}
                <a href="#beta" className="font-semibold text-(--wa-accent) underline">
                  joining the beta
                </a>
                .
              </p>
              <div className="mt-4 divide-y divide-(--wa-line) border-y border-(--wa-line)">
                <button type="button" onClick={() => setStage({ kind: "idle" })} className={ROW}>
                  <StickerIcon name="again" className={ROW_ICON} />
                  Make another from this video
                </button>
                <button type="button" onClick={startOver} className={ROW}>
                  <StickerIcon name="close" className={ROW_ICON} />
                  Start over
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5">
              <button
                type="button"
                onClick={makeClip}
                disabled={busy || dubActive}
                aria-busy={busy}
                className={`${PRIMARY} relative min-h-13 overflow-hidden disabled:cursor-wait`}
              >
                {busy && "percent" in stage && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 start-0 bg-black/20 transition-[width] dark:bg-white/30"
                    style={{ width: `${stage.kind === "converting" ? 100 : stage.percent}%` }}
                  />
                )}
                <span className="relative flex items-center gap-2">
                  {busy && <span aria-hidden="true" className={SPINNER} />}
                  {busy ? stageLabel(stage) : "Make sticker"}
                </span>
              </button>
              {stage.kind === "idle" && botReady === false && (
                <p className="mt-3 rounded-xl bg-(--wa-raised) px-4 py-3 text-sm text-(--wa-muted)">
                  Our WhatsApp helper is offline right now. You can still make your clip, and it saves as an MP4
                  instead of giving you a code.
                </p>
              )}
              {stage.kind === "error" && (
                <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/60 dark:text-red-200">
                  {stage.message}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <DownloadWait active={busy} />

      {askReview && (
        <ReviewPrompt
          onClose={closeReview}
          text={t.review}
          primaryClassName="bg-(--wa-accent) text-(--wa-on-accent) hover:bg-(--wa-accent-hover)"
        />
      )}
    </div>
  );
}
