// Turns each picture of the visitor's video into a picture of the clip: the
// clip's exact size, black around it, in the brightness and colour form every
// phone expects from a video (BT.709, 16 to 235).
//
// A browser left to itself goes through screen colours on the way. That rounds
// every pixel twice, and Chrome on Windows then stretches the brightness and
// counts on the player to undo it. Measured in January 2027 on a camera clip,
// skipping that detour was worth more than half again as much data.
//
//   copy   the picture already has the right size: its own pixels are moved
//          over, with no detour
//   resize anything else (4K, wide, HDR, odd shapes): the graphics chip scales
//          it with a sharp filter and writes the same form itself
//
// Then the brightness is sharpened a little, about as much as compression is
// going to soften it. In the same tests that brought the finished clip closer
// to the original on all three videos; twice as much did not.
//
// One picture after the other, each of them waited for, is slow. So both ways
// also exist in a fast form that gives the same picture, with several under way
// at once:
//
//   memory   copy, but the chip moves the pixels
//   straight resize, and the chip takes the picture from the video decoder
//   canvas   resize, and the browser draws the picture first, as in the slow way
//
// Devices differ, so the first picture is made the slow way and the fast way,
// and so is another one now and then. Only what gives the same picture is used.

import type { VideoSample } from "mediabunny";
import type { PicturePlace } from "@/lib/status-clip";

/** What the clip says about its colours. */
const COLOURS = { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } as const;

/** One plane, or one of two woven together, of a picture in memory. */
type Plane = { data: Uint8Array; offset: number; stride: number; step: number };

/**
 * Copies a plane, turned clockwise. width and height are the plane's own, before
 * turning. Works in small squares: a turned copy that runs along whole rows
 * jumps through memory and is several times slower.
 */
export function copyPlane(from: Plane, width: number, height: number, turn: number, to: Plane) {
  const { stride, step } = from;
  if (turn === 0 && step === 1 && to.step === 1) {
    for (let y = 0; y < height; y++) {
      const at = from.offset + y * stride;
      to.data.set(from.data.subarray(at, at + width), to.offset + y * to.stride);
    }
    return;
  }
  // Where the top left pixel of the turned picture comes from, and how far to
  // move in the original for one step right and one step down.
  const lastRow = (height - 1) * stride;
  const lastColumn = (width - 1) * step;
  const [start, right, down] =
    turn === 90
      ? [lastRow, -stride, step]
      : turn === 180
        ? [lastRow + lastColumn, -step, -stride]
        : turn === 270
          ? [lastColumn, stride, -step]
          : [0, step, stride];
  const columns = turn % 180 ? height : width;
  const rows = turn % 180 ? width : height;
  const source = from.data;
  const target = to.data;
  const SQUARE = 32;
  for (let top = 0; top < rows; top += SQUARE) {
    const bottom = Math.min(top + SQUARE, rows);
    for (let left = 0; left < columns; left += SQUARE) {
      const end = Math.min(left + SQUARE, columns);
      for (let y = top; y < bottom; y++) {
        let s = from.offset + start + y * down + left * right;
        let d = to.offset + y * to.stride + left * to.step;
        for (let x = left; x < end; x++) {
          target[d] = source[s];
          s += right;
          d += to.step;
        }
      }
    }
  }
}

const plain = (value: string | null, ...allowed: string[]) => value === null || allowed.includes(value);

/** Whether the picture's own pixels can go into the clip as they are. */
export function canCopy(s: VideoSample, place: PicturePlace): boolean {
  const { codedWidth: width, codedHeight: height, colorSpace: c } = s;
  const turned = s.rotation % 180 !== 0;
  return (
    (s.format === "NV12" || s.format === "I420") &&
    !s.flip &&
    s.squarePixelWidth === width &&
    s.squarePixelHeight === height &&
    width % 2 === 0 &&
    height % 2 === 0 &&
    (turned ? height : width) === place.width &&
    (turned ? width : height) === place.height &&
    c.fullRange !== true &&
    plain(c.matrix, "bt709") &&
    plain(c.primaries, "bt709") &&
    plain(c.transfer, "bt709", "smpte170m", "iec61966-2-1")
  );
}

/** Everything about a picture that decides how it has to be treated. */
function kindOf(s: VideoSample): string {
  const { matrix, primaries, transfer, fullRange } = s.colorSpace;
  return [s.format, s.codedWidth, s.codedHeight, s.rotation, s.flip, matrix, primaries, transfer, fullRange].join();
}

/** Whether the chip may take this picture from the decoder. HDR and odd shapes are left to the browser. */
function canGoStraight(s: VideoSample): boolean {
  const { codedWidth: width, codedHeight: height, colorSpace: c } = s;
  return (
    !s.flip &&
    s.squarePixelWidth === width &&
    s.squarePixelHeight === height &&
    width * height <= MAX_CANVAS &&
    plain(c.primaries, "bt709", "smpte170m", "bt470bg") &&
    plain(c.transfer, "bt709", "smpte170m", "iec61966-2-1")
  );
}

/** Whether a picture shows enough to notice if it were turned, mirrored or missing. */
export function isTelling(picture: Uint8Array, width: number, place: PicturePlace): boolean {
  const at = (x: number, y: number) => picture[(place.top + y) * width + place.left + x];
  let sideways = 0;
  let upsideDown = 0;
  let dots = 0;
  for (let y = 0; y < place.height; y += 17) {
    for (let x = 0; x < place.width; x += 17) {
      sideways += Math.abs(at(x, y) - at(place.width - 1 - x, y));
      upsideDown += Math.abs(at(x, y) - at(x, place.height - 1 - y));
      dots++;
    }
  }
  return Math.min(sideways, upsideDown) > 3 * dots;
}

/** How different two pictures are: the average step between their values, out of 255. */
export function difference(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.length; i += 31) {
    sum += Math.abs(a[i] - b[i]);
    count++;
  }
  return sum / count;
}

type FastWay = "memory" | "straight" | "canvas";
/** The most that a picture made the fast way may differ. Nobody can see half a step. */
const ALIKE: Record<FastWay, number> = { memory: 0.01, straight: 0.5, canvas: 0.01 };
/** More than this is another picture, or none. */
const WRONG = 4;

/** Makes the clip's pictures. */
export class FrameMaker {
  /** The picture being built: brightness, then the two colours woven together. */
  private readonly picture: Uint8Array<ArrayBuffer>;
  /** One that was made the fast way. */
  private readonly fetched: Uint8Array<ArrayBuffer>;
  private raw = new Uint8Array(0);
  private readonly rooms: Uint8Array[] = [];
  /** null on a device whose graphics chip cannot be used. */
  private graphics: Graphics | null | undefined;
  private copies = true;
  private last: Promise<unknown> = Promise.resolve();
  /** The fast way that works here for this kind of picture. null while none is known. */
  private fast: FastWay | null = null;
  /** Whether a picture with enough in it has proved that. */
  private sure = false;
  private kind = "";
  /** Pictures of this kind so far, and which of them is the next to be made both ways. */
  private count = 0;
  private compareAt = 0;
  private readonly width: number;
  private readonly height: number;
  private readonly place: PicturePlace;
  private readonly mayBeFast: boolean;

  constructor(width: number, height: number, place: PicturePlace, mayBeFast: boolean) {
    this.width = width;
    this.height = height;
    this.place = place;
    this.mayBeFast = mayBeFast;
    const dots = width * height;
    this.picture = new Uint8Array((dots * 3) / 2);
    this.picture.fill(16, 0, dots).fill(128, dots);
    this.fetched = new Uint8Array(this.picture.length);
  }

  /** Whether it is worth making several pictures at once. */
  get isFast(): boolean {
    return this.fast !== null;
  }

  /** How the latest kind of picture is made, for our log. */
  get way(): string {
    return this.fast ?? "slow";
  }

  /**
   * Makes the clip's picture out of one of the video's, and closes that one.
   * The finished picture has no time yet.
   */
  make(sample: VideoSample): Promise<VideoFrame> {
    const kind = kindOf(sample);
    if (kind !== this.kind) {
      this.kind = kind;
      this.fast = null;
      this.sure = false;
      this.count = 0;
      this.compareAt = this.mayBeFast ? 0 : Infinity;
    }
    const compare = this.count++ >= this.compareAt;
    if (this.fast && !compare) return this.makeFast(sample, this.fast);
    if (compare) this.compareAt = Infinity; // compare() says when the next one is due
    const made = this.last
      .then(() => this.draw(sample))
      .then(() => (compare ? this.compare(sample) : undefined))
      .then(() => this.frame(this.picture))
      .finally(() => sample.close());
    this.last = made.catch(() => {});
    return made;
  }

  private async makeFast(sample: VideoSample, way: FastWay): Promise<VideoFrame> {
    // A video decoder has only a few pictures to lend, so this one goes back soon.
    const ticket = await this.begin(sample, way).finally(() => sample.close());
    return this.end(ticket, (picture) => this.frame(picture));
  }

  /** Hands a picture to the chip. */
  private async begin(sample: VideoSample, way: FastWay): Promise<Ticket> {
    const graphics = this.graphics!;
    if (way === "memory") {
      const size = sample.allocationSize();
      let room = this.rooms.pop();
      if (!room || room.length < size) room = new Uint8Array(size);
      graphics.put(sample, room, await sample.copyTo(room));
      this.rooms.push(room);
    } else if (way === "straight") {
      graphics.take(sample);
    } else {
      graphics.resize(sample);
    }
    return graphics.begin();
  }

  /** Waits for the chip. The picture it gives is only good until the next one comes. */
  private async end<T>(ticket: Ticket, look: (picture: Uint8Array<ArrayBuffer>) => T): Promise<T> {
    const graphics = this.graphics!;
    await graphics.wait(ticket);
    graphics.fetch(ticket, this.fetched);
    return look(this.fetched);
  }

  /** Makes the picture just drawn once more, the fast way, and keeps to that if it is the same. */
  private async compare(sample: VideoSample) {
    const { picture, width, place } = this;
    if (!this.graphics) return;
    const ways: FastWay[] =
      this.copies && canCopy(sample, place) ? ["memory"] : canGoStraight(sample) ? ["straight", "canvas"] : ["canvas"];
    for (const way of this.fast ? [this.fast] : ways) {
      const off = await this.end(await this.begin(sample, way), (made) => difference(made, picture));
      if (this.fast && off > (this.sure ? WRONG : ALIKE[way])) throw new Error("The graphics chip made another picture");
      if (!this.fast && off <= ALIKE[way]) this.fast = way;
    }
    if (!this.fast) return;
    // A plain picture, like the start of a fade from black, proves little.
    this.sure ||= isTelling(picture, width, place);
    // The first picture, the eleventh, and then less and less often.
    this.compareAt = this.sure ? this.count * 3 + 7 : this.count + 9;
  }

  /** To be asked when all pictures are made: throws if the chip had trouble on the way. */
  check() {
    if (this.fast) this.graphics!.check();
  }

  /** Puts one picture of the video in place, step by step. */
  private async draw(sample: VideoSample): Promise<void> {
    let copied = false;
    if (this.copies && canCopy(sample, this.place)) {
      try {
        await this.copy(sample);
        copied = true;
      } catch {
        // Some phones keep a decoded picture where the page cannot read it.
        this.copies = false;
      }
    }
    if (this.graphics === undefined) {
      try {
        this.graphics = new Graphics(this.width, this.height, this.place);
      } catch {
        this.graphics = null;
      }
    }
    if (copied) {
      try {
        this.graphics?.load(this.picture);
        this.graphics?.finish(this.picture);
      } catch (err) {
        // The picture is good as it is, should the chip let us down even without the extra work.
        if (this.mayBeFast) throw err;
        this.graphics = null;
      }
    } else {
      if (!this.graphics) throw new Error("No graphics chip for resizing");
      this.graphics.resize(sample);
      this.graphics.finish(this.picture);
    }
  }

  private async copy(sample: VideoSample) {
    const size = sample.allocationSize();
    if (this.raw.length < size) this.raw = new Uint8Array(size);
    const planes = await sample.copyTo(this.raw);
    const { codedWidth: w, codedHeight: h, rotation } = sample;
    const { width, height, place, picture, raw } = this;

    const from = (i: number, offset = 0, step = 1): Plane => ({
      data: raw,
      offset: planes[i].offset + offset,
      stride: planes[i].stride,
      step,
    });
    copyPlane(from(0), w, h, rotation, {
      data: picture,
      offset: place.top * width + place.left,
      stride: width,
      step: 1,
    });

    const colours = width * height + (place.top / 2) * width + place.left;
    const into = (offset: number, step: number): Plane => ({ data: picture, offset: colours + offset, stride: width, step });
    if (sample.format === "NV12" && rotation === 0) {
      copyPlane(from(1), w, h / 2, 0, into(0, 1));
    } else {
      const woven = sample.format === "NV12";
      copyPlane(woven ? from(1, 0, 2) : from(1), w / 2, h / 2, rotation, into(0, 2));
      copyPlane(woven ? from(1, 1, 2) : from(2), w / 2, h / 2, rotation, into(1, 2));
    }
  }

  /** The picture as the encoder takes it. */
  private frame(picture: Uint8Array<ArrayBuffer>): VideoFrame {
    return new VideoFrame(picture, {
      format: "NV12",
      codedWidth: this.width,
      codedHeight: this.height,
      timestamp: 0,
      colorSpace: COLOURS,
    });
  }

  close() {
    this.graphics?.close();
    this.graphics = null;
  }
}

// ---------------------------------------------------------------------------
// The work on the graphics chip. Resizing goes first across, then down. Then
// the picture is written in the clip's own form, four bytes to each dot of the
// result. Sharpening works on that form, so reading it back gives the finished
// picture.

const CORNERS = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

const START = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D source;
`;

// Phones store an upright video lying on its side. This finds a dot of the
// upright picture in the stored one.
const STORED = `
uniform int turn;
uniform ivec2 last;
ivec2 stored(ivec2 p) {
  if (turn == 90) return ivec2(p.y, last.y - p.x);
  if (turn == 180) return last - p;
  if (turn == 270) return ivec2(last.x - p.y, p.x);
  return p;
}`;

// Where the picture sits between the black bars.
const PLACE = `
uniform ivec4 place;
uniform int height;
bool inside(int x, int y) {
  return x >= place.x && y >= place.y && x < place.x + place.z && y < place.y + place.w;
}`;

// Puts a picture of the right size in its place, pixel for pixel. Its colours
// come as one plane with both woven together, or as two.
const PUT = `${START}${STORED}${PLACE}
uniform sampler2D blue;
uniform sampler2D red;
uniform bool woven;
out vec4 color;
float bright(int x, int y) {
  return inside(x, y) ? texelFetch(source, stored(ivec2(x, y) - place.xy), 0).r : 16.0 / 255.0;
}
vec2 colour(int x, int y) {
  if (!inside(x, y)) return vec2(128.0 / 255.0);
  ivec2 at = stored(ivec2(x, y) - place.xy) / 2;
  vec2 second = texelFetch(red, at, 0).rg;
  return vec2(texelFetch(blue, at, 0).r, woven ? second.g : second.r);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int x = at.x * 4;
  int y = (at.y - height) * 2;
  if (at.y < height) color = vec4(bright(x, at.y), bright(x + 1, at.y), bright(x + 2, at.y), bright(x + 3, at.y));
  else color = vec4(colour(x, y), colour(x + 2, y));
}`;

/**
 * For every dot of the result: where to look in the original, and how much each
 * look counts. The filter is a sharp one, two pixels wide each way (Lanczos, in
 * the form that needs no sine). Making a picture smaller widens it, so no fine
 * line is skipped. Between two dots the chip sees a mix of them, so one look is
 * enough for two neighbours.
 */
export function looksFor(from: number, to: number): { count: number; table: Float32Array } {
  const ratio = from / to;
  const wide = Math.max(ratio, 1);
  const weight = (x: number) => {
    const a = 0.4 * x * x - 1;
    const b = 0.25 * x * x - 1;
    return (1.5625 * a * a - 0.5625) * b * b;
  };
  const rows: [number, number][][] = [];
  for (let at = 0; at < to; at++) {
    const centre = (at + 0.5) * ratio - 0.5;
    const parts = new Map<number, number>();
    let total = 0;
    for (let i = Math.ceil(centre - 2 * wide); i <= Math.floor(centre + 2 * wide); i++) {
      const w = weight((i - centre) / wide);
      const dot = Math.min(from - 1, Math.max(0, i));
      parts.set(dot, (parts.get(dot) ?? 0) + w);
      total += w;
    }
    const row: [number, number][] = [];
    let before = NaN;
    for (const [dot, w] of parts) {
      if (Math.abs(w) < 1e-6) continue;
      const share = w / total;
      const look = row.at(-1);
      if (look && before === dot - 1 && look[0] === before && look[1] * share > 0) {
        look[1] += share;
        look[0] += share / look[1];
      } else row.push([dot, share]);
      before = dot;
    }
    rows.push(row);
  }
  const count = Math.max(...rows.map((row) => row.length));
  const table = new Float32Array(count * to * 2);
  rows.forEach((row, at) => row.forEach((look, i) => table.set(look, (at * count + i) * 2)));
  return { count, table };
}

// Brings the picture to its size in one direction.
const RESIZE = `${START}
uniform highp sampler2D looks;
uniform int count;
uniform bool across;
uniform int turn;
uniform vec2 last;
out vec4 color;
void main() {
  vec2 at = floor(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < count; i++) {
    vec2 look = texelFetch(looks, ivec2(i, across ? at.x : at.y), 0).rg;
    vec2 p = across ? vec2(look.r, at.y) : vec2(at.x, look.r);
    if (turn == 90) p = vec2(p.y, last.y - p.x);
    else if (turn == 180) p = last - p;
    else if (turn == 270) p = vec2(last.x - p.y, p.x);
    sum += look.g * textureLod(source, (p + 0.5) / (last + 1.0), 0.0).rgb;
  }
  color = vec4(sum, 1.0);
}`;

// Writes red, green and blue in the clip's own form, one colour for every four
// dots.
const PACK = `${START}${STORED}${PLACE}
out vec4 color;
const vec3 LIGHT = vec3(0.2126, 0.7152, 0.0722);
vec3 dot_(int x, int y) {
  x = clamp(x, place.x, place.x + place.z - 1);
  return clamp(texelFetch(source, stored(ivec2(x, y) - place.xy), 0).rgb, 0.0, 1.0);
}
float bright(int x, int y) {
  return inside(x, y) ? 16.0 + 219.0 * dot(dot_(x, y), LIGHT) : 16.0;
}
vec2 colour(int x, int y) {
  if (!inside(x, y)) return vec2(128.0);
  vec3 c = 0.25 * (dot_(x, y) + dot_(x, y + 1))
    + 0.125 * (dot_(x - 1, y) + dot_(x - 1, y + 1) + dot_(x + 1, y) + dot_(x + 1, y + 1));
  float l = dot(c, LIGHT);
  return 128.0 + 224.0 * vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int x = at.x * 4;
  int y = (at.y - height) * 2;
  if (at.y < height) color = vec4(bright(x, at.y), bright(x + 1, at.y), bright(x + 2, at.y), bright(x + 3, at.y)) / 255.0;
  else color = vec4(colour(x, y), colour(x + 2, y)) / 255.0;
}`;

// Sharpens less where the picture already has strong edges, so it draws no
// halos, and less in the dark, so it wakes no noise. The idea is AMD's
// (FidelityFX CAS). Four dots at a time; bars and colours pass through.
const SHARPEN = `${START}
uniform ivec4 place;
out vec4 color;
mat3x4 row(ivec2 at, ivec4 x) {
  int y = clamp(at.y, place.y, place.y + place.w - 1);
  vec4 c = texelFetch(source, ivec2(at.x, y), 0);
  vec4 before = vec4(texelFetch(source, ivec2(max(at.x - 1, 0), y), 0).a, c.rgb);
  vec4 after = vec4(c.gba, texelFetch(source, ivec2(min(at.x + 1, textureSize(source, 0).x - 1), y), 0).r);
  return mat3x4(mix(before, c, equal(x, ivec4(place.x))), c, mix(after, c, equal(x, ivec4(place.x + place.z - 1))));
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  color = texelFetch(source, at, 0);
  if (at.y < place.y || at.y >= place.y + place.w) return;
  ivec4 x = at.x * 4 + ivec4(0, 1, 2, 3);
  mat3x4 a = row(at - ivec2(0, 1), x);
  mat3x4 b = row(at, x);
  mat3x4 c = row(at + ivec2(0, 1), x);
  vec4 low = min(min(min(b[0], b[1]), min(b[2], a[1])), c[1]);
  vec4 high = max(max(max(b[0], b[1]), max(b[2], a[1])), c[1]);
  low += min(low, min(min(a[0], a[2]), min(c[0], c[2])));
  high += max(high, max(max(a[0], a[2]), max(c[0], c[2])));
  vec4 amount = sqrt(clamp(min(low, 2.0 - high) / max(high, 0.01), 0.0, 1.0)) * -0.07;
  vec4 sharp = ((a[1] + b[0] + b[2] + c[1]) * amount + b[1]) / (1.0 + 4.0 * amount);
  color = mix(color, sharp, vec4(greaterThanEqual(x, ivec4(place.x))) * vec4(lessThan(x, ivec4(place.x + place.z))));
}`;

/** The most pixels an iPhone allows in one canvas. */
const MAX_CANVAS = 16_000_000;

type Target = { texture: WebGLTexture; buffer: WebGLFramebuffer };
type Looks = { texture: WebGLTexture; count: number };
type Program = { program: WebGLProgram; spot: (name: string) => WebGLUniformLocation | null };
/** A picture the chip is still working on. */
type Ticket = { buffer: WebGLBuffer; done: WebGLSync };

/** Lets the browser get on with other things. In a hidden tab timers slow to one a second, messages do not. */
const pause = () =>
  new Promise<void>((resolve) => {
    if (!document.hidden) return void setTimeout(resolve, 1);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

class Graphics {
  private readonly gl: WebGL2RenderingContext;
  private readonly putting: Program;
  private readonly resizing: Program;
  private readonly packing: Program;
  private readonly sharpening: Program;
  private readonly source: WebGLTexture;
  /** Brightness and colours of a picture from memory. */
  private planes: { kind: string; textures: WebGLTexture[] } | null = null;
  /** What resizing needs, for pictures of one size. */
  private sizes: { kind: string; looks: [Looks, Looks]; middle: Target; small: Target } | null = null;
  private readonly packed: Target;
  private readonly result: Target;
  private readonly fine: boolean;
  private readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private readonly spare: WebGLBuffer[] = [];
  private readonly width: number;
  private readonly height: number;
  private readonly place: PicturePlace;

  constructor(width: number, height: number, place: PicturePlace) {
    this.width = width;
    this.height = height;
    this.place = place;
    const gl = document.createElement("canvas").getContext("webgl2", { antialias: false, depth: false });
    const context = this.canvas.getContext("2d", { alpha: false });
    if (!gl || !context) throw new Error("No graphics chip");
    this.gl = gl;
    this.context = context;
    // Halfway values may fall a little outside black and white. Where the chip
    // can keep them, the edges come out cleaner.
    this.fine = Boolean(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"));
    this.putting = this.program(PUT);
    this.resizing = this.program(RESIZE);
    this.packing = this.program(PACK);
    this.sharpening = this.program(SHARPEN);
    this.source = this.texture(gl.LINEAR);
    this.packed = this.target(gl.RGBA8, width / 4, (height * 3) / 2);
    this.result = this.target(gl.RGBA8, width / 4, (height * 3) / 2);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("No room on the graphics chip");
  }

  private program(code: string): Program {
    const { gl, place } = this;
    const program = gl.createProgram();
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, CORNERS],
      [gl.FRAGMENT_SHADER, code],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error("The graphics chip went away");
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("The graphics chip refused the filter");
    // Asking the chip where a setting lives makes the page wait, so it is asked once.
    const spots = new Map<string, WebGLUniformLocation | null>();
    const spot = (name: string) => {
      if (!spots.has(name)) spots.set(name, gl.getUniformLocation(program, name));
      return spots.get(name)!;
    };
    gl.useProgram(program);
    gl.uniform4i(spot("place"), place.left, place.top, place.width, place.height);
    gl.uniform1i(spot("height"), this.height);
    return { program, spot };
  }

  private texture(filter: number = this.gl.NEAREST): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** A texture to draw into. */
  private target(form: number, width: number, height: number, filter?: number): Target {
    const { gl } = this;
    const texture = this.texture(filter);
    gl.texStorage2D(gl.TEXTURE_2D, 1, form, width, height);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer };
  }

  private looks(from: number, to: number): Looks {
    const { gl } = this;
    const { count, table } = looksFor(from, to);
    const texture = this.texture();
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, count, to);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, count, to, gl.RG, gl.FLOAT, table);
    return { texture, count };
  }

  private pass(
    { program, spot }: Program,
    from: WebGLTexture,
    to: Target,
    width: number,
    height: number,
    settings?: (gl: WebGL2RenderingContext, spot: Program["spot"]) => void,
  ) {
    const { gl } = this;
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
    gl.viewport(0, 0, width, height);
    settings?.(gl, spot);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Takes a picture that already has the right size. */
  load(picture: Uint8Array) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.packed.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.width / 4, (this.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  }

  /** Draws the video's picture at its place in the clip. */
  resize(sample: VideoSample) {
    const { gl, canvas } = this;
    // The browser draws the picture upright, in square pixels and normal
    // colours, whatever the phone filmed.
    const shrink = Math.min(1, Math.sqrt(MAX_CANVAS / (sample.displayWidth * sample.displayHeight)));
    const width = Math.round(sample.displayWidth * shrink);
    const height = Math.round(sample.displayHeight * shrink);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    sample.draw(this.context, 0, 0, width, height);

    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    this.scale(width, height, 0);
  }

  /** Puts the video's picture at its place, without a detour through a canvas. */
  take(sample: VideoSample) {
    const { gl } = this;
    const { codedWidth, codedHeight, rotation } = sample;
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    const video = sample.toVideoFrame();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
    video.close();
    const turned = rotation % 180 !== 0;
    this.scale(turned ? codedHeight : codedWidth, turned ? codedWidth : codedHeight, rotation);
  }

  /** Puts a picture that already has the right size at its place, straight from memory. */
  put(sample: VideoSample, raw: Uint8Array, planes: PlaneLayout[]) {
    const { gl } = this;
    const { format, codedWidth, codedHeight, rotation } = sample;
    const woven = format === "NV12";
    const sizes = planes.map((_, i) => ({
      form: i && woven ? ([gl.RG8, gl.RG, 2] as const) : ([gl.R8, gl.RED, 1] as const),
      width: i ? codedWidth / 2 : codedWidth,
      height: i ? codedHeight / 2 : codedHeight,
    }));
    const kind = [format, codedWidth, codedHeight].join();
    if (this.planes?.kind !== kind) {
      this.planes?.textures.forEach((texture) => gl.deleteTexture(texture));
      const textures = sizes.map(({ form, width, height }) => {
        const texture = this.texture();
        gl.texStorage2D(gl.TEXTURE_2D, 1, form[0], width, height);
        return texture;
      });
      this.planes = { kind, textures };
    }
    const { textures } = this.planes;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    sizes.forEach(({ form: [, form, bytes], width, height }, i) => {
      gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, planes[i].stride / bytes);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, form, gl.UNSIGNED_BYTE, raw, planes[i].offset);
    });
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, textures[woven ? 1 : 2]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, textures[1]);
    gl.activeTexture(gl.TEXTURE0);
    this.pass(this.putting, textures[0], this.packed, this.width / 4, (this.height * 3) / 2, (gl, spot) => {
      gl.uniform1i(spot("blue"), 1);
      gl.uniform1i(spot("red"), 2);
      gl.uniform1i(spot("woven"), woven ? 1 : 0);
      gl.uniform1i(spot("turn"), rotation);
      gl.uniform2i(spot("last"), codedWidth - 1, codedHeight - 1);
    });
  }

  /** Brings the picture to its size and puts it in its place. Width and height are those of the upright picture. */
  private scale(width: number, height: number, turn: number) {
    const { gl, place } = this;
    const last = turn % 180 ? [height - 1, width - 1] : [width - 1, height - 1];
    let picture = this.source;
    if (width !== place.width || height !== place.height) {
      const kind = [width, height].join();
      if (this.sizes?.kind !== kind) {
        for (const old of this.sizes ? [this.sizes.middle, this.sizes.small] : []) {
          gl.deleteTexture(old.texture);
          gl.deleteFramebuffer(old.buffer);
        }
        this.sizes?.looks.forEach(({ texture }) => gl.deleteTexture(texture));
        const form = this.fine ? gl.RGBA16F : gl.RGBA8;
        this.sizes = {
          kind,
          looks: [this.looks(width, place.width), this.looks(height, place.height)],
          middle: this.target(form, place.width, height, gl.LINEAR),
          small: this.target(form, place.width, place.height),
        };
      }
      const { looks, middle, small } = this.sizes;
      const go = (i: 0 | 1, to: Target, height: number, turn: number, last: number[]) => {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, looks[i].texture);
        gl.activeTexture(gl.TEXTURE0);
        this.pass(this.resizing, picture, to, place.width, height, (gl, spot) => {
          gl.uniform1i(spot("looks"), 1);
          gl.uniform1i(spot("count"), looks[i].count);
          gl.uniform1i(spot("across"), i === 0 ? 1 : 0);
          gl.uniform1i(spot("turn"), turn);
          gl.uniform2f(spot("last"), last[0], last[1]);
        });
        picture = to.texture;
      };
      go(0, middle, height, turn, last);
      go(1, small, place.height, 0, [place.width - 1, height - 1]);
      turn = 0;
    }
    this.pass(this.packing, picture, this.packed, this.width / 4, (this.height * 3) / 2, (gl, spot) => {
      gl.uniform1i(spot("turn"), turn);
      gl.uniform2i(spot("last"), last[0], last[1]);
    });
  }

  /** Sharpens the picture and reads it back. */
  finish(picture: Uint8Array) {
    const { gl } = this;
    this.pass(this.sharpening, this.packed.texture, this.result, this.width / 4, (this.height * 3) / 2);
    gl.readPixels(0, 0, this.width / 4, (this.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    this.check();
  }

  check() {
    const { gl } = this;
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error("The graphics chip gave up");
  }

  /** The same, but without waiting for the chip. */
  begin(): Ticket {
    const { gl } = this;
    this.pass(this.sharpening, this.packed.texture, this.result, this.width / 4, (this.height * 3) / 2);
    const used = this.spare.pop();
    const buffer = used ?? gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    if (!used) gl.bufferData(gl.PIXEL_PACK_BUFFER, (this.width * this.height * 3) / 2, gl.STREAM_READ);
    gl.readPixels(0, 0, this.width / 4, (this.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!done) throw new Error("The graphics chip gave up");
    return { buffer, done };
  }

  /** Waits until the chip has finished a picture. */
  async wait({ done }: Ticket) {
    const { gl } = this;
    const giveUp = performance.now() + 10_000;
    while (gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) {
      if (performance.now() > giveUp) throw new Error("The graphics chip stopped answering");
      await pause();
    }
  }

  fetch({ buffer, done }: Ticket, picture: Uint8Array) {
    const { gl } = this;
    gl.deleteSync(done);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, picture);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.spare.push(buffer);
    if (gl.isContextLost()) throw new Error("The graphics chip gave up");
  }

  close() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
