// Cuts the sticker's few seconds out of a video on the visitor's own phone,
// so only those seconds are uploaded. A phone video is often 30 to 80 MB and
// a phone's upload is slow, so sending the whole file was most of the wait,
// and a 4K original was also slow for the server to read.
//
// The video already in the preview is played, and each frame drawn onto a
// canvas the size of the sticker (cropped to the square the visitor chose),
// which the browser's own MediaRecorder records with the sound. That takes as
// long as the clip runs, a few seconds, and gives a file of about 1 MB.
//
// Every step can fail on some browser or phone. When one does, the caller
// uploads the whole file instead, which always works, just slower.

import { STICKER_SIZE } from "@/lib/sticker-clip";

// Plenty for a 512 pixel clip that is made into a WebP sticker later.
const VIDEO_BITS = 1_500_000;
const AUDIO_BITS = 128_000;

/** What the browser can record into, best first. Our ffmpeg reads all of them. */
const TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

/**
 * Whether cutting the clip here beats sending the whole file. Recording takes
 * as long as the clip, so it pays once the file would take longer than that
 * to send: on a phone upload of about 6 Mbps, around 0.75 MB a second of clip.
 */
export function worthRecording(fileBytes: number, clipSeconds: number): boolean {
  const mb = 1024 * 1024;
  return fileBytes > Math.max(3 * mb, clipSeconds * 0.75 * mb);
}

/** The sound of the preview video, sent through Web Audio so it can be recorded. */
export type SoundRoute = {
  video: HTMLVideoElement;
  context: AudioContext;
  source: MediaElementAudioSourceNode;
};

/** Whether this browser has everything recording needs. */
export function canRecordClips(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function" &&
    typeof AudioContext !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function" &&
    TYPES.some((t) => MediaRecorder.isTypeSupported(t))
  );
}

/**
 * Must run inside the tap on Make sticker: browsers only let a page start
 * sound, and play a video with sound, in answer to a tap. Reuses the route
 * made for the same video element before, since an element can only ever be
 * given one. Once routed, the preview plays its sound through it as before.
 */
export function routeSound(video: HTMLVideoElement, previous: SoundRoute | null): SoundRoute | null {
  try {
    let route = previous && previous.video === video ? previous : null;
    if (!route) {
      if (previous) void previous.context.close().catch(() => {});
      const context = new AudioContext();
      const source = context.createMediaElementSource(video);
      source.connect(context.destination);
      route = { video, context, source };
    }
    void route.context.resume().catch(() => {});
    // Playing inside the tap is what lets the recording play a moment later
    // on iPhones. Paused at once, so nothing is heard.
    const started = video.play();
    video.pause();
    void started?.catch(() => {});
    return route;
  } catch {
    return null;
  }
}

function waitFor(target: EventTarget, event: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      resolve(ok);
    };
    const onEvent = () => done(true);
    const timer = setTimeout(() => done(false), ms);
    target.addEventListener(event, onEvent, { once: true });
  });
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** How bright a picture is on average, 0 to 255, from a tiny copy of it. */
function brightness(image: CanvasImageSource): number | null {
  try {
    const probe = document.createElement("canvas");
    probe.width = 16;
    probe.height = 16;
    const paint = probe.getContext("2d", { willReadFrequently: true });
    if (!paint) return null;
    paint.drawImage(image, 0, 0, 16, 16);
    const px = paint.getImageData(0, 0, 16, 16).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    return sum / (px.length / 4);
  } catch {
    return null;
  }
}

/**
 * Some browsers record a canvas as black frames without saying so. The
 * recording's first frame is opened and compared with the frame that was
 * drawn; a black one where the video was not black is thrown away. A browser
 * that will not open it here is given the benefit of the doubt.
 */
async function looksRight(blob: Blob, width: number, height: number, expected: number | null): Promise<boolean> {
  const url = URL.createObjectURL(blob);
  const check = document.createElement("video");
  check.muted = true;
  check.playsInline = true;
  check.preload = "auto";
  try {
    check.src = url;
    const loaded = waitFor(check, "loadeddata", 3000);
    void check.play().catch(() => {});
    if (!(await loaded)) return true;
    check.pause();
    if (check.videoWidth !== width || check.videoHeight !== height) return false;
    const seen = brightness(check);
    if (expected === null || seen === null) return true;
    return !(expected > 24 && seen < 8);
  } finally {
    check.removeAttribute("src");
    check.load();
    URL.revokeObjectURL(url);
  }
}

export type RecordedClip = { file: File; seconds: number };

/**
 * Plays the chosen seconds of the preview video and records them, cropped
 * and scaled to the sticker. Resolves with the recording, or null whenever
 * anything goes wrong, so the caller can upload the whole file instead.
 */
export async function recordClip(opts: {
  route: SoundRoute;
  start: number;
  length: number;
  square: boolean;
  /** Where the square sits along the longer side, 0 to 1. */
  cropAt: number;
  name: string;
  /**
   * false when the clip's sound does not matter, because the visitor's own
   * voice is going on it. A clip with nothing to hear is then still accepted.
   */
  needSound?: boolean;
  onProgress: (share: number) => void;
}): Promise<RecordedClip | null> {
  const { route, start, length, square, cropAt } = opts;
  const { video, context, source } = route;
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  // A video this browser cannot play, or a page already behind an ad tab:
  // the whole file is sent instead, which works either way.
  if (!type || !vw || !vh || video.error || document.visibilityState === "hidden") return null;

  // The part of the frame that is kept, and the canvas it is drawn on.
  const side = Math.min(vw, vh);
  const crop = square
    ? { sx: (vw - side) * cropAt, sy: (vh - side) * cropAt, sw: side, sh: side, cw: STICKER_SIZE, ch: STICKER_SIZE }
    : {
        sx: 0,
        sy: 0,
        sw: vw,
        sh: vh,
        cw: even((vw * STICKER_SIZE) / Math.max(vw, vh)),
        ch: even((vh * STICKER_SIZE) / Math.max(vw, vh)),
      };
  const canvas = document.createElement("canvas");
  canvas.width = crop.cw;
  canvas.height = crop.ch;
  // Safari records a canvas reliably only while it is in the page. Kept out
  // of sight and out of the way.
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1";
  document.body.appendChild(canvas);
  const paint = canvas.getContext("2d");
  if (!paint) {
    canvas.remove();
    return null;
  }
  const draw = () => paint.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.cw, crop.ch);

  const wasMuted = video.muted;
  const wasVolume = video.volume;
  let recorder: MediaRecorder | null = null;
  let tracks: MediaStreamTrack[] = [];
  let stopped = false;
  let hidden = false;
  const onHidden = () => {
    if (document.visibilityState === "hidden") hidden = true;
  };

  try {
    video.pause();
    video.currentTime = start;
    if (!(await waitFor(video, "seeked", 5000))) return null;
    draw();
    const firstLight = brightness(canvas);

    // A muted preview gives silence to the recording too. The sound goes to
    // the recording only, so the clip plays quietly while it is cut, and the
    // preview gets its sound back afterwards.
    video.muted = false;
    video.volume = 1;
    const sink = context.createMediaStreamDestination();
    source.disconnect();
    source.connect(sink);
    // Listens along, because a browser that hands Web Audio silence would
    // make a sound sticker with no sound. Never hearing anything sends the
    // whole file instead, which costs only a video that really is silent.
    const ear = context.createAnalyser();
    ear.fftSize = 2048;
    source.connect(ear);
    const samples = new Float32Array(ear.fftSize);
    let loudest = 0;
    const listen = () => {
      ear.getFloatTimeDomainData(samples);
      for (const v of samples) if (Math.abs(v) > loudest) loudest = Math.abs(v);
    };
    void context.resume().catch(() => {});
    tracks = [...canvas.captureStream(30).getVideoTracks(), ...sink.stream.getAudioTracks()];
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: type,
      videoBitsPerSecond: VIDEO_BITS,
      audioBitsPerSecond: AUDIO_BITS,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const finished = waitFor(recorder, "stop", (length + 30) * 1000);

    // A phone that leaves the page stops drawing, and the clip would come
    // out frozen, so that recording is thrown away.
    document.addEventListener("visibilitychange", onHidden);
    const end = start + length;
    const finish = () => {
      if (stopped) return;
      stopped = true;
      video.pause();
      if (recorder?.state === "recording") recorder.stop();
    };
    const frame = () => {
      if (stopped) return;
      draw();
      if (loudest < 0.001) listen();
      opts.onProgress(Math.min(1, Math.max(0, (video.currentTime - start) / length)));
      if (video.currentTime >= end || video.ended) return finish();
      if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(frame);
      else requestAnimationFrame(frame);
    };

    recorder.start(1000);
    await video.play();
    frame();
    // Also stopped by the clock, for a video whose last frames never come.
    const guard = setTimeout(finish, length * 1000 + 4000);
    const ok = await finished;
    clearTimeout(guard);
    listen();
    if (!ok || hidden || (opts.needSound !== false && loudest < 0.001)) return null;

    const blob = new Blob(chunks, { type: type.split(";")[0] });
    // Even a still picture with sound comes to more than this; less is a failure.
    if (blob.size < 20_000) return null;
    if (!(await looksRight(blob, crop.cw, crop.ch, firstLight))) return null;
    const ext = blob.type === "video/mp4" ? "mp4" : "webm";
    const base = opts.name.replace(/\.[a-z0-9]{1,5}$/i, "") || "clip";
    return { file: new File([blob], `${base}.${ext}`, { type: blob.type }), seconds: length };
  } catch {
    return null;
  } finally {
    stopped = true;
    document.removeEventListener("visibilitychange", onHidden);
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Already stopping.
      }
    }
    for (const t of tracks) t.stop();
    try {
      source.disconnect();
      source.connect(context.destination);
    } catch {
      // The context was closed; the preview is being replaced anyway.
    }
    video.pause();
    video.muted = wasMuted;
    video.volume = wasVolume;
    canvas.remove();
  }
}
