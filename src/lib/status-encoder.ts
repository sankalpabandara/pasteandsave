// Makes the Status clips in the visitor's own browser. The video is never
// uploaded: the browser's built in video encoder does the work and Mediabunny
// reads and writes the files. Loaded only when a video is chosen, so the page
// itself stays light.

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  EncodedPacket,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSampleSink,
  canEncodeAudio,
  type ConversionAudioOptions,
  type InputVideoTrack,
} from "mediabunny";
import {
  STATUS_AUDIO_KBPS,
  STATUS_MAX_BYTES,
  STATUS_MAX_SECONDS,
  clipPreset,
  clipRate,
  placePicture,
  tagSquarePixels,
  videoBitrate,
  type StatusPart,
  type StatusPreset,
  type StatusQuality,
} from "@/lib/status-clip";
import { FrameMaker } from "@/lib/status-frames";

// Whole frames cost the most bits. Fewer of them leaves more for detail.
const KEY_FRAME_SECONDS = 5;
// An encoder starts carefully and needs about a third of a second to get sharp,
// which is exactly the moment people see first. So it gets the first picture
// this many times before the clip begins, and those frames are thrown away.
const WARM_UP = 15;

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
  /** Pictures a second in the finished clip. */
  rate: number;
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
      rate: clipRate((await video.computePacketStats(120)).averagePacketRate),
      hasSound: audio !== null,
    };
  } catch (err) {
    input.dispose();
    throw err instanceof StatusError ? err : new StatusError(UNREADABLE);
  }
}

export type StatusClip = { blob: Blob; seconds: number; silent: boolean };

type Job = {
  video: StatusVideo;
  part: StatusPart;
  preset: StatusPreset;
  bitrate: number;
  sound: ConversionAudioOptions;
  onProgress: (share: number) => void;
  signal: AbortSignal;
};
type Made = { file: Uint8Array; silent: boolean };

/** Makes one part. Throws an AbortError when the signal stops it. */
export async function makeClip(
  video: StatusVideo,
  part: StatusPart,
  quality: StatusQuality,
  onProgress: (share: number) => void,
  signal: AbortSignal,
): Promise<StatusClip> {
  const preset = clipPreset(quality, video.width, video.height);
  const seconds = part.end - part.start;
  let bitrate = videoBitrate(preset, seconds, Math.min(video.duration, STATUS_MAX_SECONDS));
  if (!(await encoderConfig(preset, bitrate, video.rate))) {
    throw new StatusError(quality === "720" ? NO_ENCODER : "This device cannot make 1080p clips. Choose 720p and try again.");
  }

  // Some browsers can write video but not AAC sound. There the sound is kept
  // as it is, which works for anything a phone filmed.
  const aac = { numberOfChannels: 2, sampleRate: 44_100, quality: new Quality({ bitrate: STATUS_AUDIO_KBPS * 1000 }) };
  const sound: ConversionAudioOptions = (await canEncodeAudio("aac", aac))
    ? { codec: "aac", ...aac, forceTranscode: true }
    : { codec: "aac" };

  // The careful way first. Should a device refuse it, Mediabunny's own way
  // still makes a good clip.
  let way = careful;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    let made: Made;
    try {
      made = await way({ video, part, preset, bitrate, sound, onProgress, signal });
    } catch (err) {
      signal.throwIfAborted();
      console.warn("Status clip failed", err);
      if (way === careful) {
        way = simple;
        attempt--;
        continue;
      }
      if (err instanceof StatusError) throw err;
      throw new StatusError(
        quality === "720"
          ? "The video could not be compressed on this device. Close other apps and try again."
          : "The video could not be compressed on this device. Close other apps, or choose 720p, and try again.",
      );
    }
    signal.throwIfAborted();

    // Encoders aim for a bitrate and can miss it, so a part that comes out too
    // heavy is made once more with fewer bits.
    const file = tagSquarePixels(made.file);
    if (file.length <= STATUS_MAX_BYTES || attempt > 0) {
      return { blob: new Blob([file], { type: "video/mp4" }), seconds, silent: made.silent };
    }
    bitrate = Math.floor((bitrate * STATUS_MAX_BYTES * 0.9) / file.length);
  }
}

/** Settings for the best H.264 this device can write, or null when it has none. */
async function encoderConfig(preset: StatusPreset, bitrate: number, rate: number): Promise<VideoEncoderConfig | null> {
  for (const codec of preset.codecs) {
    const config: VideoEncoderConfig = {
      codec,
      width: preset.width,
      height: preset.height,
      bitrate,
      bitrateMode: "variable",
      framerate: rate,
      latencyMode: "quality",
      avc: { format: "avc" },
    };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch {
      // Not even understood here. Try the next one.
    }
  }
  return null;
}

/** Every picture is prepared by FrameMaker and handed to the encoder ready made. */
async function careful(job: Job): Promise<Made> {
  const { video, part, preset, bitrate, sound, signal } = job;
  const track = await video.input.getPrimaryVideoTrack();
  const config = await encoderConfig(preset, bitrate, video.rate);
  if (!track || !config) throw new StatusError(UNREADABLE);

  // A fresh output, so the place a phone wrote into the video stays behind.
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const pictures = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(pictures, { frameRate: video.rate });
  const voice = video.hasSound
    ? await Conversion.init({
        input: video.input,
        output,
        composable: true,
        tracks: "primary",
        trim: { start: part.start, end: part.end },
        video: { discard: true },
        audio: sound,
        copy: { shiftTolerance: Infinity },
        showWarnings: false,
      })
    : null;
  const audible = voice !== null && voice.isValid && voice.utilizedTracks.some((t) => t.isAudioTrack());

  await output.start();
  try {
    await Promise.all([writePictures(job, track, config, pictures), audible ? voice.execute() : null]);
    signal.throwIfAborted();
    await output.finalize();
  } catch (err) {
    if (audible) void voice.cancel().catch(() => {});
    await output.cancel().catch(() => {});
    throw err;
  }
  return { file: new Uint8Array(target.buffer!), silent: video.hasSound && !audible };
}

async function writePictures(job: Job, track: InputVideoTrack, config: VideoEncoderConfig, out: EncodedVideoPacketSource) {
  const { part, preset, signal, video } = job;
  const { rate } = video;
  const step = 1_000_000 / rate;
  const total = Math.max(1, Math.round((part.end - part.start) * rate));
  const keyEvery = Math.round(KEY_FRAME_SECONDS * rate);

  let failure: unknown = null;
  let header: EncodedVideoChunkMetadata | undefined;
  let written = 0;
  let writing: Promise<void> = Promise.resolve();
  const encoder = new VideoEncoder({
    error: (err) => void (failure ??= err),
    output: (chunk, about) => {
      if (about?.decoderConfig) header = about;
      const at = Math.round(chunk.timestamp / step) - WARM_UP;
      if (at < 0) return;
      const packet = EncodedPacket.fromEncodedChunk(chunk).clone({ timestamp: at / rate, duration: 1 / rate });
      const first = written++ === 0;
      writing = writing.then(() => out.add(packet, first ? header : about)).catch((err) => void (failure ??= err));
    },
  });
  const maker = new FrameMaker(preset.width, preset.height, placePicture(preset, video.width, video.height));

  // Frames handed over, counting the warm up, and pictures of the clip so far.
  let handed = 0;
  let done = 0;
  async function hand(key: boolean) {
    const frame = maker.frame(Math.round(handed * step), Math.round(step));
    encoder.encode(frame, { keyFrame: key });
    frame.close();
    handed++;
    // Never far ahead of the encoder, or a phone runs out of memory.
    for (let waits = 0; encoder.encodeQueueSize > 3 && !failure; waits++) {
      if (waits > 30) throw new Error("The encoder stopped answering");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000);
        encoder.addEventListener("dequeue", () => (clearTimeout(timer), resolve()), { once: true });
      });
    }
    if (failure) throw failure;
    signal.throwIfAborted();
  }
  async function add() {
    if (done === 0) for (let i = 0; i < WARM_UP; i++) await hand(i === 0);
    await hand(done % keyEvery === 0);
    done++;
    job.onProgress(Math.min(1, done / total));
  }

  try {
    encoder.configure(config);
    let origin: number | null = null;
    for await (const sample of new VideoSampleSink(track).samples(part.start, part.end)) {
      try {
        // A picture mostly over before the part begins belongs to the one before.
        const left = sample.timestamp + sample.duration - part.start;
        if (origin === null && left < sample.duration / 2) continue;
        origin ??= sample.timestamp;
        const place = Math.floor((sample.timestamp - origin) * rate + 0.25);
        if (place < done) continue;
        if (place >= total) break;
        // A gap in the video holds the picture before it.
        while (done < place) await add();
        await maker.draw(sample);
        await add();
      } finally {
        sample.close();
      }
    }
    if (done === 0) throw new Error("The video has no pictures here");
    while (done < total) await add();
    await encoder.flush();
    await writing;
    if (failure) throw failure;
  } finally {
    if (encoder.state !== "closed") encoder.close();
    maker.close();
  }
}

/** Mediabunny's own way: the browser resizes and recolours the pictures. */
async function simple(job: Job): Promise<Made> {
  const { video, part, preset, bitrate, sound, onProgress, signal } = job;
  const target = new BufferTarget();
  const conversion = await Conversion.init({
    input: video.input,
    output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
    tracks: "primary",
    trim: { start: part.start, end: part.end },
    video: {
      width: preset.width,
      height: preset.height,
      fit: "contain",
      frameRate: video.rate,
      allowTransformationMetadata: false,
      codec: "avc",
      quality: new Quality({ bitrate, bitrateMode: "variable" }),
      keyFrameInterval: KEY_FRAME_SECONDS,
      forceTranscode: true,
    },
    audio: sound,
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
  } finally {
    signal.removeEventListener("abort", stop);
  }
  return { file: new Uint8Array(target.buffer!), silent };
}
