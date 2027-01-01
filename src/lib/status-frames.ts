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
function canCopy(s: VideoSample, place: PicturePlace): boolean {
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

/** Makes the clip's pictures, one at a time. */
export class FrameMaker {
  /** The picture being built: brightness, then the two colours woven together. */
  private readonly picture: Uint8Array<ArrayBuffer>;
  private raw = new Uint8Array(0);
  /** null on a device whose graphics chip cannot be used. */
  private graphics: Graphics | null | undefined;
  private copies = true;
  /** How the last picture was made, for the tests. */
  way: "copy" | "resize" | null = null;
  private readonly width: number;
  private readonly height: number;
  private readonly place: PicturePlace;

  constructor(width: number, height: number, place: PicturePlace) {
    this.width = width;
    this.height = height;
    this.place = place;
    const dots = width * height;
    this.picture = new Uint8Array((dots * 3) / 2);
    this.picture.fill(16, 0, dots).fill(128, dots);
  }

  /** Puts one picture of the video in place. */
  async draw(sample: VideoSample): Promise<void> {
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
      // Good as it is, should the chip let us down.
      try {
        this.graphics?.load(this.picture);
        this.graphics?.finish(this.picture);
      } catch {
        this.graphics = null;
      }
    } else {
      if (!this.graphics) throw new Error("No graphics chip for resizing");
      this.graphics.resize(sample);
      this.graphics.finish(this.picture);
    }
    this.way = copied ? "copy" : "resize";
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

  /** The picture as the encoder takes it. Times are in millionths of a second. */
  frame(timestamp: number, duration: number): VideoFrame {
    return new VideoFrame(this.picture, {
      format: "NV12",
      codedWidth: this.width,
      codedHeight: this.height,
      timestamp,
      duration,
      colorSpace: COLOURS,
    });
  }

  close() {
    this.graphics?.close();
    this.graphics = null;
  }
}

// ---------------------------------------------------------------------------
// The work on the graphics chip. Resizing goes first across, then down, and
// the second step writes the clip's own form, four bytes to each dot of the
// result. Sharpening works on that form, so reading it back gives the
// finished picture.

const CORNERS = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

// A sharp filter two pixels wide each way (Lanczos, in the form that needs no
// sine). Making a picture smaller widens it, so no fine line is skipped.
const FILTER = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D source;
uniform float ratio;
uniform int length;
float weight(float x) {
  x = min(abs(x), 2.0);
  float a = 0.4 * x * x - 1.0;
  float b = 0.25 * x * x - 1.0;
  return (1.5625 * a * a - 0.5625) * b * b;
}
vec3 along(int at, int other, bool across) {
  float centre = (float(at) + 0.5) * ratio - 0.5;
  float wide = max(ratio, 1.0);
  int first = int(ceil(centre - 2.0 * wide));
  int last = int(floor(centre + 2.0 * wide));
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = first; i <= last; i++) {
    int j = clamp(i, 0, length - 1);
    float w = weight((float(i) - centre) / wide);
    sum += w * texelFetch(source, across ? ivec2(j, other) : ivec2(other, j), 0).rgb;
    total += w;
  }
  return sum / total;
}`;

const ACROSS = `${FILTER}
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  color = vec4(along(at.x, at.y, true), 1.0);
}`;

const DOWN = `${FILTER}
uniform ivec4 place;
uniform int height;
out vec4 color;
vec3 dot_(int x, int y) {
  return clamp(along(y - place.y, x - place.x, false), 0.0, 1.0);
}
bool inside(int x, int y) {
  return x >= place.x && y >= place.y && x < place.x + place.z && y < place.y + place.w;
}
float bright(int x, int y) {
  if (!inside(x, y)) return 16.0;
  return 16.0 + 219.0 * dot(dot_(x, y), vec3(0.2126, 0.7152, 0.0722));
}
vec2 colour(int x, int y) {
  if (!inside(x, y)) return vec2(128.0);
  int before = max(x - 1, place.x);
  int after = min(x + 1, place.x + place.z - 1);
  vec3 c = 0.25 * (dot_(x, y) + dot_(x, y + 1))
    + 0.125 * (dot_(before, y) + dot_(before, y + 1) + dot_(after, y) + dot_(after, y + 1));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 128.0 + 224.0 * vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  if (at.y < height) {
    int x = at.x * 4;
    color = vec4(bright(x, at.y), bright(x + 1, at.y), bright(x + 2, at.y), bright(x + 3, at.y)) / 255.0;
  } else {
    int y = (at.y - height) * 2;
    color = vec4(colour(at.x * 4, y), colour(at.x * 4 + 2, y)) / 255.0;
  }
}`;

// Sharpens less where the picture already has strong edges, so it draws no
// halos, and less in the dark, so it wakes no noise. The idea is AMD's
// (FidelityFX CAS). Four dots at a time; bars and colours pass through.
const SHARPEN = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D source;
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

class Graphics {
  private readonly gl: WebGL2RenderingContext;
  private readonly across: WebGLProgram;
  private readonly down: WebGLProgram;
  private readonly sharpen: WebGLProgram;
  private readonly source: WebGLTexture;
  private readonly middle: Target;
  private readonly packed: Target;
  private readonly result: Target;
  private readonly fine: boolean;
  private readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private middleHeight = 0;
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
    this.across = this.program(ACROSS);
    this.down = this.program(DOWN);
    this.sharpen = this.program(SHARPEN);
    this.source = this.texture();
    this.middle = this.target();
    this.packed = this.target(width / 4, (height * 3) / 2);
    this.result = this.target(width / 4, (height * 3) / 2);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("No room on the graphics chip");
  }

  private program(code: string): WebGLProgram {
    const { gl } = this;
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
    return program;
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** A texture to draw into. Without a size it gets its room later. */
  private target(width = 0, height = 0): Target {
    const { gl } = this;
    const texture = this.texture();
    if (width) gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, buffer };
  }

  /** length: how many dots the filter reads from, size: how many it makes of them. */
  private pass(program: WebGLProgram, from: WebGLTexture, to: Target, width: number, height: number, length = 1, size = 1) {
    const { gl, place } = this;
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.buffer);
    gl.viewport(0, 0, width, height);
    gl.uniform1f(gl.getUniformLocation(program, "ratio"), length / size);
    gl.uniform1i(gl.getUniformLocation(program, "length"), length);
    gl.uniform4i(gl.getUniformLocation(program, "place"), place.left, place.top, place.width, place.height);
    gl.uniform1i(gl.getUniformLocation(program, "height"), this.height);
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
    const { gl, place, canvas, middle } = this;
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
    if (this.middleHeight !== height) {
      this.middleHeight = height;
      gl.bindTexture(gl.TEXTURE_2D, middle.texture);
      if (this.fine) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, place.width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, place.width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    this.pass(this.across, this.source, middle, place.width, height, width, place.width);
    this.pass(this.down, middle.texture, this.packed, this.width / 4, (this.height * 3) / 2, height, place.height);
  }

  /** Sharpens the picture and reads it back. */
  finish(picture: Uint8Array) {
    const { gl } = this;
    this.pass(this.sharpen, this.packed.texture, this.result, this.width / 4, (this.height * 3) / 2);
    gl.readPixels(0, 0, this.width / 4, (this.height * 3) / 2, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error("The graphics chip gave up");
  }

  close() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
