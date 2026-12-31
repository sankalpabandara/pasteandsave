// Makes the Status clips in the visitor's own browser. The video is never
// uploaded: the browser's built in video encoder does the work and Mediabunny
// reads and writes the files. Loaded only when a video is chosen, so the page
// itself stays light.

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import {
  STATUS_AUDIO_KBPS,
  STATUS_FPS,
  STATUS_MAX_BYTES,
  STATUS_PRESETS,
  cropFor,
  tagSquarePixels,
  videoBitrate,
  type StatusPart,
  type StatusQuality,
} from "@/lib/status-clip";

/** A problem the visitor can be told about in plain words. */
export class StatusError extends Error {}

export const NO_ENCODER =
  "This browser cannot make videos. Open this page in the newest Chrome, Edge or Safari and try again.";
const UNREADABLE = "This file could not be read as a video. Try another one.";

export type StatusVideo = {
  input: Input;
  duration: number;
  width: number;
  height: number;
  hasSound: boolean;
};

export async function openVideo(file: Blob): Promise<StatusVideo> {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") throw new StatusError(NO_ENCODER);
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new StatusError("There is no video in this file. Choose a video.");
    if (!(await video.canDecode())) {
      throw new StatusError(
        "This browser cannot open this kind of video. Try the page on the phone that filmed it, or save the video as H.264 first.",
      );
    }
    const audio = await input.getPrimaryAudioTrack();
    return {
      input,
      duration: await input.computeDuration(),
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      hasSound: audio !== null,
    };
  } catch (err) {
    input.dispose();
    throw err instanceof StatusError ? err : new StatusError(UNREADABLE);
  }
}

export type StatusClip = { blob: Blob; seconds: number; silent: boolean };

/** Makes one part. Throws an AbortError when the signal stops it. */
export async function makeClip(
  video: StatusVideo,
  part: StatusPart,
  quality: StatusQuality,
  onProgress: (share: number) => void,
  signal: AbortSignal,
): Promise<StatusClip> {
  const preset = STATUS_PRESETS[quality];
  const seconds = part.end - part.start;
  let bitrate = videoBitrate(preset, seconds);

  const size = { width: preset.width, height: preset.height, frameRate: STATUS_FPS };
  if (!(await canEncodeVideo("avc", { ...size, quality: new Quality({ bitrate, bitrateMode: "variable" }) }))) {
    throw new StatusError(quality === "1080" ? "This device cannot make 1080p clips. Choose 720p and try again." : NO_ENCODER);
  }
  // Some browsers can write video but not AAC sound. There the sound is kept
  // as it is, which works for anything a phone filmed.
  const newSound = await canEncodeAudio("aac", {
    numberOfChannels: 2,
    sampleRate: 44_100,
    quality: new Quality({ bitrate: STATUS_AUDIO_KBPS * 1000 }),
  });

  // Encoders aim for a bitrate and can miss it, so a part that comes out too
  // heavy is made once more with fewer bits.
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input: video.input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      tracks: "primary",
      trim: { start: part.start, end: part.end },
      video: {
        ...size,
        fit: "contain",
        crop: cropFor(preset, video.width, video.height),
        allowTransformationMetadata: false,
        codec: "avc",
        quality: new Quality({ bitrate, bitrateMode: "variable" }),
        keyFrameInterval: 2,
        forceTranscode: true,
      },
      audio: newSound
        ? {
            codec: "aac",
            numberOfChannels: 2,
            sampleRate: 44_100,
            quality: new Quality({ bitrate: STATUS_AUDIO_KBPS * 1000 }),
            forceTranscode: true,
          }
        : { codec: "aac" },
      copy: { shiftTolerance: Infinity },
      // Phones write the place a video was filmed into the file. Leave it out.
      tags: {},
      showWarnings: false,
    });
    if (!conversion.isValid || !conversion.utilizedTracks.some((t) => t.isVideoTrack())) throw new StatusError(UNREADABLE);
    const silent = video.hasSound && !conversion.utilizedTracks.some((t) => t.isAudioTrack());

    conversion.onProgress = (p) => onProgress(Math.min(1, p));
    const stop = () => void conversion.cancel();
    signal.addEventListener("abort", stop, { once: true });
    try {
      await conversion.execute();
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof ConversionCanceledError) throw err;
      console.warn("Status clip failed", err);
      throw new StatusError(
        quality === "1080"
          ? "The video could not be compressed on this device. Close other apps, or choose 720p, and try again."
          : "The video could not be compressed on this device. Close other apps and try again.",
      );
    } finally {
      signal.removeEventListener("abort", stop);
    }
    signal.throwIfAborted();

    const file = tagSquarePixels(new Uint8Array(target.buffer!));
    if (file.length <= STATUS_MAX_BYTES || attempt > 0) {
      return { blob: new Blob([file], { type: "video/mp4" }), seconds, silent };
    }
    bitrate = Math.floor((bitrate * STATUS_MAX_BYTES * 0.9) / file.length);
  }
}
