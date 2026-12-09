"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { StickerIcon } from "@/components/StickerIcons";
import { PRIMARY, SECONDARY, SPINNER } from "@/components/sticker-styles";
import { DUB_UPLOAD_MAX_BYTES } from "@/lib/sticker-clip";

// Dubbing: the visitor's own voice in place of a clip's sound, or on top of it
// quietly. They record while the clip plays without its sound, or choose an
// audio file. It is sent to the server at once (see /api/sticker/dub), which
// checks it and answers with an id; the sticker is made with that id later.

export type SoundMode = "original" | "dub";

/**
 * A voice the server is holding for this visitor. url plays it back here. The
 * recording itself is kept too, because an id works once and for ten minutes:
 * a second sticker from the same voice, or a slow visitor, sends it again.
 */
export type DubValue = { id: string; seconds: number; url: string; label: string; blob: Blob; at: number };

/** Sends a voice to be checked and held. Resolves with its id, or the words to show. */
export async function uploadVoice(blob: Blob): Promise<{ id: string; seconds: number } | { error: string }> {
  try {
    const res = await fetch("/api/sticker/dub", {
      method: "POST",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
    });
    const data = (await res.json().catch(() => ({}))) as { id?: unknown; seconds?: unknown; error?: unknown };
    if (!res.ok || typeof data.id !== "string") {
      return { error: typeof data.error === "string" ? data.error : "Your voice could not be sent. Please try again." };
    }
    return { id: data.id, seconds: Number(data.seconds) || 0 };
  } catch {
    return { error: "Your voice could not be sent. Check your connection and try again." };
  }
}

type Phase = "idle" | "counting" | "recording" | "sending";

const MAX_MB = Math.round(DUB_UPLOAD_MAX_BYTES / (1024 * 1024));
// Seconds counted down before recording starts, so the clip is not missed.
const COUNT_FROM = 3;
const COUNT_STEP_MS = 700;
// What phones record in, best first. Safari only makes MP4, Chrome and Firefox WebM.
const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

function micMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The microphone is blocked. Allow it for this site in your browser settings and try again. You can also choose an audio file.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No microphone was found. Choose an audio file instead.";
  }
  return "The microphone could not start. Choose an audio file instead.";
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Whether the chosen video is playing on the page, so the voice can be timed to it. */
  hasPicture: boolean;
  start: number;
  length: number;
  disabled: boolean;
  mode: SoundMode;
  onMode: (mode: SoundMode) => void;
  dub: DubValue | null;
  onDub: (dub: DubValue | null) => void;
  keepOriginal: boolean;
  onKeepOriginal: (keep: boolean) => void;
  /** Told when recording or sending starts and ends, so the rest of the tool can wait. */
  onActive: (active: boolean) => void;
};

export default function VoiceDub({
  videoRef,
  hasPicture,
  start,
  length,
  disabled,
  mode,
  onMode,
  dub,
  onDub,
  keepOriginal,
  onKeepOriginal,
  onActive,
}: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [count, setCount] = useState(COUNT_FROM);
  const [elapsed, setElapsed] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Everything that has to be undone when a recording ends or the page leaves.
  const run = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const tickRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewTimer = useRef<number | null>(null);
  const videoState = useRef<{ muted: boolean; volume: number } | null>(null);

  useEffect(() => {
    onActive(phase !== "idle");
  }, [phase, onActive]);

  // The video is left as it was found: its sound is switched off while the
  // voice is recorded or played with it, and given back afterwards.
  const quietVideo = useCallback(
    (volume: number) => {
      const video = videoRef.current;
      if (!video || !hasPicture) return;
      if (!videoState.current) videoState.current = { muted: video.muted, volume: video.volume };
      video.muted = volume === 0;
      video.volume = volume === 0 ? video.volume : volume;
    },
    [videoRef, hasPicture],
  );
  const restoreVideo = useCallback(() => {
    const video = videoRef.current;
    if (video) video.pause();
    if (video && videoState.current) {
      video.muted = videoState.current.muted;
      video.volume = videoState.current.volume;
    }
    videoState.current = null;
  }, [videoRef]);

  const releaseMic = useCallback(() => {
    if (tickRef.current !== null) window.clearInterval(tickRef.current);
    tickRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const stopPreview = useCallback(() => {
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    previewTimer.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    restoreVideo();
    setPreviewing(false);
  }, [restoreVideo]);

  // Gone from the page: stop the microphone, the playback and any recording.
  useEffect(() => {
    return () => {
      run.current += 1;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      releaseMic();
      audioRef.current?.pause();
      if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    };
  }, [releaseMic]);

  // A recording's address is let go when it is replaced or the page leaves.
  useEffect(() => {
    const url = dub?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [dub?.url]);

  async function send(blob: Blob, label: string) {
    if (blob.size < 1500) {
      setPhase("idle");
      setNote("That recording is empty. Try again, a little closer to the microphone.");
      return;
    }
    if (blob.size > DUB_UPLOAD_MAX_BYTES) {
      setPhase("idle");
      setNote(`That file is larger than ${MAX_MB} MB. Choose a shorter one.`);
      return;
    }
    setPhase("sending");
    const sent = await uploadVoice(blob);
    if ("error" in sent) {
      setNote(sent.error);
    } else {
      onDub({ id: sent.id, seconds: sent.seconds, url: URL.createObjectURL(blob), label, blob, at: Date.now() });
      setNote(null);
    }
    setPhase("idle");
  }

  async function startRecording() {
    if (phase !== "idle" || disabled) return;
    stopPreview();
    setNote(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNote("This browser cannot record your voice. Choose an audio file instead.");
      return;
    }
    const mine = ++run.current;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      setNote(micMessage(err));
      return;
    }
    if (mine !== run.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    const type = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    } catch {
      releaseMic();
      setNote("This browser cannot record your voice. Choose an audio file instead.");
      return;
    }
    recorderRef.current = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      releaseMic();
      restoreVideo();
      if (mine !== run.current) return;
      void send(new Blob(chunks, { type: recorder.mimeType || type || "audio/webm" }), "Your recording");
    };

    // The clip waits on its first frame while 3, 2, 1 counts down.
    const video = hasPicture ? videoRef.current : null;
    if (video) {
      video.pause();
      video.currentTime = start;
    }
    setPhase("counting");
    for (let n = COUNT_FROM; n >= 1; n--) {
      setCount(n);
      await sleep(COUNT_STEP_MS);
      if (mine !== run.current) return;
    }

    recorder.start();
    const began = performance.now();
    setElapsed(0);
    setPhase("recording");
    if (video) {
      quietVideo(0);
      video.currentTime = start;
      void video.play().catch(() => {});
    }
    tickRef.current = window.setInterval(() => {
      const seconds = (performance.now() - began) / 1000;
      setElapsed(Math.min(seconds, length));
      if (seconds >= length) stopRecording();
    }, 100);
  }

  function cancelCount() {
    run.current += 1;
    releaseMic();
    restoreVideo();
    setPhase("idle");
  }

  function stopRecording() {
    if (tickRef.current !== null) window.clearInterval(tickRef.current);
    tickRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
  }

  function chooseAudio(file: File | undefined) {
    if (!file) return;
    stopPreview();
    setNote(null);
    if (!file.type.startsWith("audio/") && !file.type.startsWith("video/") && !/\.(mp3|m4a|aac|wav|ogg|oga|opus|webm|amr|3gp|flac)$/i.test(file.name)) {
      setNote("That is not an audio file. Choose a recording or an audio file.");
      return;
    }
    void send(file, file.name.replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 40) || "Audio file");
  }

  // The voice together with the clip, so the timing can be judged before the
  // sticker is made.
  function playTogether() {
    if (!dub) return;
    if (previewing) {
      stopPreview();
      return;
    }
    const audio = new Audio(dub.url);
    audioRef.current = audio;
    const video = hasPicture ? videoRef.current : null;
    if (video) {
      quietVideo(keepOriginal ? 0.25 : 0);
      video.currentTime = start;
      void video.play().catch(() => {});
    }
    audio.onended = stopPreview;
    audio.play().catch(() => {
      setNote("This browser would not play the recording here.");
      stopPreview();
    });
    previewTimer.current = window.setTimeout(stopPreview, Math.min(dub.seconds || length, length) * 1000 + 150);
    setPreviewing(true);
  }

  const working = phase !== "idle";
  const choices: { id: SoundMode; label: string }[] = [
    { id: "original", label: "Clip's own sound" },
    { id: "dub", label: "Your voice" },
  ];

  return (
    <div>
      <p id="sound-label" className="font-semibold">
        Sound
      </p>
      <div role="radiogroup" aria-labelledby="sound-label" className="mt-2 grid grid-cols-2 gap-1 rounded-full bg-(--wa-raised) p-1">
        {choices.map((c) => {
          const on = mode === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled || working}
              onClick={() => {
                stopPreview();
                onMode(c.id);
              }}
              className={`min-h-11 rounded-full px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                on ? "bg-(--wa-panel) text-(--wa-accent) shadow-(--wa-shadow)" : "text-(--wa-muted)"
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {mode === "dub" && (
        <div className="mt-3">
          {phase === "idle" && !dub && (
            <>
              <p className="text-sm text-(--wa-muted)">
                {hasPicture
                  ? "Tap Record. After 3, 2, 1 the clip plays without its sound while you speak over it."
                  : "Tap Record, then speak for as long as the clip runs."}{" "}
                Or choose an audio file. Your voice takes the place of the clip&apos;s sound.
              </p>
              <button type="button" onClick={() => void startRecording()} disabled={disabled} className={`${PRIMARY} mt-3`}>
                <StickerIcon name="mic" />
                Record your voice
              </button>
              <label
                className={`${SECONDARY} mt-2 w-full cursor-pointer has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-(--wa-accent) ${
                  disabled ? "pointer-events-none opacity-60" : ""
                }`}
              >
                Choose an audio file
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  disabled={disabled}
                  onChange={(e) => {
                    chooseAudio(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </>
          )}

          {phase === "counting" && (
            <div className="rounded-xl bg-(--wa-raised) px-4 py-5 text-center">
              <p className="text-sm font-semibold text-(--wa-muted)">Get ready</p>
              <p className="text-5xl font-bold tabular-nums text-(--wa-accent)" aria-hidden="true">
                {count}
              </p>
              <button type="button" onClick={cancelCount} className={`${SECONDARY} mx-auto mt-3`}>
                Cancel
              </button>
            </div>
          )}

          {phase === "recording" && (
            <div className="rounded-xl bg-(--wa-raised) px-4 py-4">
              <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-red-600 motion-reduce:animate-none" />
                  Recording
                </span>
                <span className="tabular-nums text-(--wa-muted)">
                  {elapsed.toFixed(1)} of {length} s
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-(--wa-track)" aria-hidden="true">
                <div className="h-full rounded-full bg-(--wa-accent)" style={{ width: `${Math.min(100, (elapsed / length) * 100)}%` }} />
              </div>
              <button type="button" onClick={stopRecording} className={`${PRIMARY} mt-3`}>
                <StickerIcon name="stop" />
                Stop
              </button>
            </div>
          )}

          {phase === "sending" && (
            <p className="flex items-center justify-center gap-2 rounded-xl bg-(--wa-raised) px-4 py-4 font-semibold">
              <span aria-hidden="true" className={SPINNER} />
              Checking your voice
            </p>
          )}

          {phase === "idle" && dub && (
            <>
              <div className="flex items-center gap-3 rounded-xl border border-(--wa-line) p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-(--wa-on-accent)">
                  <StickerIcon name="mic" className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{dub.label}</p>
                  <p className="text-sm tabular-nums text-(--wa-muted)">{dub.seconds.toFixed(1)} s</p>
                </div>
              </div>
              {dub.seconds > length + 0.5 && (
                <p className="mt-2 text-sm text-(--wa-muted)">Your voice is longer than the clip, so its end is cut off.</p>
              )}
              {dub.seconds > 0 && dub.seconds < length - 1 && (
                <p className="mt-2 text-sm text-(--wa-muted)">Your voice is shorter than the clip, so the rest is silent.</p>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={playTogether} disabled={disabled} className={SECONDARY}>
                  <StickerIcon name={previewing ? "stop" : "play"} className="size-4" />
                  {previewing ? "Stop" : "Preview"}
                </button>
                <button type="button" onClick={() => void startRecording()} disabled={disabled} className={SECONDARY}>
                  <StickerIcon name="mic" className="size-4" />
                  Record again
                </button>
                <label
                  className={`${SECONDARY} cursor-pointer has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-(--wa-accent) ${
                    disabled ? "pointer-events-none opacity-60" : ""
                  }`}
                >
                  Choose a file
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    disabled={disabled}
                    onChange={(e) => {
                      chooseAudio(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    stopPreview();
                    onDub(null);
                  }}
                  disabled={disabled}
                  className={SECONDARY}
                >
                  Remove
                </button>
              </div>
            </>
          )}

          {note && (
            <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/60 dark:text-red-200">
              {note}
            </p>
          )}

          <label className="mt-4 flex cursor-pointer items-center gap-4 border-t border-(--wa-line) pt-4">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Keep the clip&apos;s own sound quietly</span>
              <span className="mt-0.5 block text-sm text-(--wa-muted)">
                Your voice stays clear and the original plays softly underneath.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={keepOriginal}
              onChange={(e) => onKeepOriginal(e.target.checked)}
              disabled={disabled || working}
              className="wa-switch"
            />
          </label>
        </div>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {phase === "counting" ? `Recording starts in ${count}` : phase === "recording" ? "Recording" : phase === "sending" ? "Checking your voice" : ""}
      </p>
    </div>
  );
}
