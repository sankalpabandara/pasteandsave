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
  STATUS_FPS,
  STATUS_MAX_BYTES,
  STATUS_MAX_SECONDS,
  STATUS_PRESETS,
  clipPreset,
  clipRate,
  placePicture,
  tagSquarePixels,
  videoBitrate,
  type PicturePlace,
  type StatusPart,
  type StatusPreset,
  type StatusQuality,
} from "@/lib/status-clip";
import { FrameMaker, canCopy } from "@/lib/status-frames";

// Whole frames cost the most bits. Fewer of them leaves more for detail.
const KEY_FRAME_SECONDS = 5;
// An encoder starts carefully and needs about a third of a second to get sharp,
// which is exactly the moment people see first. So it gets the first picture
// this many times before the clip begins, and those frames are thrown away.
const WARM_UP = 15;
// Pictures in the making at once, and frames an encoder may have without giving
// one back. More would not be faster, and a phone would run out of memory.
const MAKING = 3;
const ENCODING = 12;
const AAC = { numberOfChannels: 2, sampleRate: 44_100, quality: new Quality({ bitrate: STATUS_AUDIO_KBPS * 1000 }) };

/** How often the fast way of making pictures may still go wrong here before it is given up. */
let chances = 2;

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

/**
 * The first question about the encoder can take a browser seconds to answer. To
 * be asked while the visitor is still looking for a video.
 */
export function warmUp() {
  if (typeof VideoEncoder === "undefined") return;
  void encoderConfig(STATUS_PRESETS["1080"], STATUS_PRESETS["1080"].maxKbps * 1000, STATUS_FPS);
  void canEncodeAudio("aac", AAC).catch(() => {});
}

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

/** took is in seconds. Like way, it is for our log: how the pictures were made, and how they were decoded. */
export type StatusClip = { blob: Blob; seconds: number; silent: boolean; took: number; way: string };

type Job = {
  video: StatusVideo;
  part: StatusPart;
  preset: StatusPreset;
  bitrate: number;
  sound: ConversionAudioOptions;
  onProgress: (share: number) => void;
  signal: AbortSignal;
  /** See status-frames.ts. */
  mayBeFast: boolean;
};
type Made = { file: Uint8Array; silent: boolean; way: string };

/** Makes one part. Throws an AbortError when the signal stops it. */
export async function makeClip(
  video: StatusVideo,
  part: StatusPart,
  quality: StatusQuality,
  onProgress: (share: number) => void,
  signal: AbortSignal,
): Promise<StatusClip> {
  const began = performance.now();
  const preset = clipPreset(quality, video.width, video.height);
  const seconds = part.end - part.start;
  let bitrate = videoBitrate(preset, seconds, Math.min(video.duration, STATUS_MAX_SECONDS));
  if (!(await encoderConfig(preset, bitrate, video.rate))) {
    throw new StatusError(quality === "720" ? NO_ENCODER : "This device cannot make 1080p clips. Choose 720p and try again.");
  }

  // Some browsers can write video but not AAC sound. There the sound is kept
  // as it is, which works for anything a phone filmed.
  const sound: ConversionAudioOptions = (await canEncodeAudio("aac", AAC))
    ? { codec: "aac", ...AAC, forceTranscode: true }
    : { codec: "aac" };

  // The fastest way first. Should a device refuse it, the slower ones make the
  // same clip, and at the very last Mediabunny's own way still makes a good one.
  let way = careful;
  let mayBeFast = chances > 0;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    let made: Made;
    try {
      made = await way({ video, part, preset, bitrate, sound, onProgress, signal, mayBeFast });
    } catch (err) {
      signal.throwIfAborted();
      console.warn("Status clip failed", err);
      if (way === careful) {
        if (!mayBeFast) way = simple;
        else chances--;
        mayBeFast = false;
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
      const took = (performance.now() - began) / 1000;
      return { blob: new Blob([file], { type: "video/mp4" }), seconds, silent: made.silent, took, way: made.way };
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

/** The decoder that proved quicker here, for each kind of video and size of its picture in the clip. */
const quicker = new Map<string, HardwareAcceleration>();

/**
 * Finds out which decoder gets its pictures to the page sooner. In many
 * computers the graphics chip decodes fast, but is slow to hand a picture over.
 */
async function quickerDecoder(track: InputVideoTrack, place: PicturePlace): Promise<HardwareAcceleration> {
  const config = await track.getDecoderConfig();
  const kind = [config?.codec, config?.codedWidth, config?.codedHeight, place.width, place.height].join();
  const known = quicker.get(kind);
  if (known || !config) return known ?? "no-preference";
  const time = async (hardwareAcceleration: HardwareAcceleration) => {
    if (!(await VideoDecoder.isConfigSupported({ ...config, hardwareAcceleration })).supported) return Infinity;
    let begin = 0;
    let count = 0;
    let room: Uint8Array | undefined;
    for await (const sample of new VideoSampleSink(track, { hardwareAcceleration }).samples()) {
      try {
        // Pictures that get a new size anyway never leave the chip.
        if (!canCopy(sample, place)) return 0;
        // How long it takes to get going says nothing about the speed.
        if (count++ === 3) begin = performance.now();
        await sample.copyTo((room ??= new Uint8Array(sample.allocationSize())));
      } finally {
        sample.close();
      }
      if (count === 15) break;
    }
    return performance.now() - begin;
  };
  let choice: HardwareAcceleration = "no-preference";
  try {
    const usual = await time("no-preference");
    if (usual && (await time("prefer-software")) < usual) choice = "prefer-software";
  } catch {
    // Not every device lets a page look at the pictures.
  }
  quicker.set(kind, choice);
  return choice;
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
  let way: string;
  try {
    [way] = await Promise.all([writePictures(job, track, config, pictures), audible ? voice.execute() : null]);
    signal.throwIfAborted();
    await output.finalize();
  } catch (err) {
    if (audible) void voice.cancel().catch(() => {});
    await output.cancel().catch(() => {});
    throw err;
  }
  return { file: new Uint8Array(target.buffer!), silent: video.hasSound && !audible, way };
}

async function writePictures(
  job: Job,
  track: InputVideoTrack,
  config: VideoEncoderConfig,
  out: EncodedVideoPacketSource,
): Promise<string> {
  const { part, preset, signal, video } = job;
  const { rate } = video;
  const step = 1_000_000 / rate;
  const total = Math.max(1, Math.round((part.end - part.start) * rate));
  const keyEvery = Math.round(KEY_FRAME_SECONDS * rate);

  let failure: unknown = null;
  let header: EncodedVideoChunkMetadata | undefined;
  let written = 0;
  let writing: Promise<void> = Promise.resolve();
  // Frames handed over and frames that came back, counting the warm up.
  let handed = 0;
  let back = 0;
  let ahead = ENCODING;
  let wake = () => {};
  const encoder = new VideoEncoder({
    error: (err) => {
      failure ??= err;
      wake();
    },
    output: (chunk, about) => {
      back++;
      wake();
      if (about?.decoderConfig) header = about;
      const at = Math.round(chunk.timestamp / step) - WARM_UP;
      if (at < 0) return;
      const packet = EncodedPacket.fromEncodedChunk(chunk).clone({ timestamp: at / rate, duration: 1 / rate });
      const first = written++ === 0;
      writing = writing.then(() => out.add(packet, first ? header : about)).catch((err) => void (failure ??= err));
    },
  });
  encoder.addEventListener("dequeue", () => wake());

  async function hand(picture: VideoFrame, key: boolean) {
    const frame = new VideoFrame(picture, { timestamp: Math.round(handed * step), duration: Math.round(step) });
    encoder.encode(frame, { keyFrame: key });
    frame.close();
    handed++;
    for (let silent = 0; !failure && (encoder.encodeQueueSize > 3 || handed - back > ahead); ) {
      const heard = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(resolve, 1000, false);
        wake = () => (clearTimeout(timer), resolve(true));
      });
      silent = heard ? 0 : silent + 1;
      if (silent > 30) throw new Error("The encoder stopped answering");
      // Some encoders keep more frames to themselves before the first comes back.
      if (!heard) ahead += MAKING;
    }
    if (failure) throw failure;
    signal.throwIfAborted();
  }

  // Pictures of the clip so far, and the last of them.
  let done = 0;
  let shown = null as VideoFrame | null;
  let told = 0;
  async function add(picture: VideoFrame) {
    if (done === 0) for (let i = 0; i < WARM_UP; i++) await hand(picture, i === 0);
    await hand(picture, done % keyEvery === 0);
    done++;
    // Often enough to look alive. Every time would slow the page down.
    const now = performance.now();
    if (now - told < 100 && done < total) return;
    told = now;
    job.onProgress(Math.min(1, done / total));
  }

  const place = placePicture(preset, video.width, video.height);
  const maker = new FrameMaker(preset.width, preset.height, place, job.mayBeFast);
  // Pictures in the making, and where in the clip they go.
  const coming: { at: number; picture: Promise<VideoFrame> }[] = [];
  async function addNext() {
    const { at, picture } = coming[0];
    const next = await picture;
    coming.shift();
    // A gap in the video holds the picture before it.
    while (shown && done < at) await add(shown);
    shown?.close();
    shown = next;
    await add(next);
  }

  try {
    encoder.configure(config);
    const hardwareAcceleration = job.mayBeFast ? await quickerDecoder(track, place) : "no-preference";
    let origin: number | null = null;
    let free = 0;
    for await (const sample of new VideoSampleSink(track, { hardwareAcceleration }).samples(part.start, part.end)) {
      // A picture mostly over before the part begins belongs to the one before.
      const left = sample.timestamp + sample.duration - part.start;
      if (origin !== null || left >= sample.duration / 2) origin ??= sample.timestamp;
      const at = origin === null ? -1 : Math.floor((sample.timestamp - origin) * rate + 0.25);
      if (at < free || at >= total) {
        sample.close();
        if (at >= total) break;
        continue;
      }
      free = at + 1;
      const picture = maker.make(sample);
      picture.catch(() => {}); // addNext hears of it
      coming.push({ at, picture });
      if (coming.length >= (maker.isFast ? MAKING : 1)) await addNext();
    }
    while (coming.length) await addNext();
    if (!shown) throw new Error("The video has no pictures here");
    while (done < total) await add(shown);
    await encoder.flush();
    await writing;
    if (failure) throw failure;
    maker.check();
    return `${maker.way} ${hardwareAcceleration}`;
  } finally {
    if (encoder.state !== "closed") encoder.close();
    maker.close();
    shown?.close();
    for (const { picture } of coming) void picture.then((p) => p.close()).catch(() => {});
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
  return { file: new Uint8Array(target.buffer!), silent, way: "simple" };
}
