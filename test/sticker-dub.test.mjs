// Dubbing a sticker with the visitor's own voice: the settings that carry the
// voice's id, where a waiting voice is kept, and the ffmpeg commands that make
// the voice into a WAV and put it on a clip.
//
// Run: node --test test/sticker-dub.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  DUB_MAX_SECONDS,
  STICKER_MAX_SECONDS,
  clipArgs,
  clipFromQuery,
  dubArgs,
  dubNormalizeArgs,
  parseClip,
} from "../src/lib/sticker-clip.ts";
import { DUB_TTL_MS, dubWorkDir, peekDub, registerDub, takeDub, waitingDubs } from "../src/lib/sticker-dubs.ts";

const ID = "0123456789abcdef0123456789abcdef";

test("a clip carries the id of a voice, and whether to keep its own sound", () => {
  assert.deepEqual(parseClip({ start: 1, length: 5, square: true, dub: ID }), {
    start: 1,
    length: 5,
    square: true,
    dub: ID,
  });
  assert.deepEqual(parseClip({ start: 1, length: 5, square: true, dub: ID, keepOriginal: true }), {
    start: 1,
    length: 5,
    square: true,
    dub: ID,
    keepOriginal: true,
  });
  // Without a voice there is nothing to keep the sound under.
  assert.deepEqual(parseClip({ start: 1, length: 5, square: true, keepOriginal: true }), { start: 1, length: 5, square: true });
  assert.deepEqual(parseClip({ start: 1, length: 5, square: true, dub: "" }), { start: 1, length: 5, square: true });
});

test("only an id the server could have made is accepted", () => {
  for (const dub of ["abc", ID.toUpperCase(), `${ID}0`, "../../etc/passwd", `${ID.slice(1)}/`, 5, {}, ["x"]]) {
    assert.equal(parseClip({ start: 0, length: 4, square: true, dub }), null, JSON.stringify(dub));
  }
  assert.equal(parseClip({ start: 0, length: 4, square: true, dub: ID, keepOriginal: "maybe" }), null);
});

test("the upload sends the voice in its query string", () => {
  const clip = clipFromQuery(new URLSearchParams(`start=2&length=6&square=1&dub=${ID}&keep=1`));
  assert.deepEqual(clip, { start: 2, length: 6, square: true, dub: ID, keepOriginal: true });
  assert.equal(clipFromQuery(new URLSearchParams("start=2&length=6&square=1&dub=nope")), null);
});

test("a waiting voice is handed over once, to the address that sent it", () => {
  const dir = dubWorkDir(os.tmpdir());
  const file = path.join(dir, "voice.wav");
  fs.writeFileSync(file, "x");
  const before = waitingDubs();
  const id = registerDub("1.2.3.4", dir, file);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(waitingDubs(), before + 1);
  assert.equal(peekDub(id, "1.2.3.4"), true);
  // Another visitor cannot use it, and trying does not use it up.
  assert.equal(peekDub(id, "9.9.9.9"), false);
  assert.equal(takeDub(id, "9.9.9.9"), null);
  assert.deepEqual(takeDub(id, "1.2.3.4"), { file, dir });
  assert.equal(takeDub(id, "1.2.3.4"), null);
  assert.equal(peekDub(id, "1.2.3.4"), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a voice that waited too long is gone, and its folder with it", async () => {
  const dir = dubWorkDir(os.tmpdir());
  const file = path.join(dir, "voice.wav");
  fs.writeFileSync(file, "x");
  const now = Date.now();
  const id = registerDub("5.5.5.5", dir, file, now);
  assert.ok(id);
  assert.equal(peekDub(id, "5.5.5.5", now + DUB_TTL_MS - 1), true);
  assert.equal(takeDub(id, "5.5.5.5", now + DUB_TTL_MS + 1), null);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.existsSync(dir), false);
});

test("one visitor cannot park more than a few voices", () => {
  const made = [];
  for (let i = 0; i < 6; i++) {
    const dir = dubWorkDir(os.tmpdir());
    const file = path.join(dir, "voice.wav");
    fs.writeFileSync(file, "x");
    made.push({ dir, id: registerDub("7.7.7.7", dir, file) });
  }
  const accepted = made.filter((m) => m.id);
  assert.equal(accepted.length, 4);
  for (const m of made) {
    if (m.id) takeDub(m.id, "7.7.7.7");
    fs.rmSync(m.dir, { recursive: true, force: true });
  }
});

test("a voice whose file is gone is not handed over", () => {
  const dir = dubWorkDir(os.tmpdir());
  const id = registerDub("8.8.8.8", dir, path.join(dir, "missing.wav"));
  assert.equal(takeDub(id, "8.8.8.8"), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the ffmpeg commands take paths and numbers as separate arguments", () => {
  const norm = dubNormalizeArgs("in put.webm", "out.wav");
  assert.ok(norm.includes("in put.webm") && norm.includes("out.wav"));
  assert.equal(norm[norm.indexOf("-t") + 1], String(DUB_MAX_SECONDS));
  assert.ok(DUB_MAX_SECONDS > STICKER_MAX_SECONDS);
  const replace = dubArgs("clip.mp4", "voice.wav", "out.mp4", 6, false);
  assert.ok(replace.includes("1:a:0"), "the voice replaces the sound");
  assert.ok(!replace.includes("-filter_complex"));
  const mixed = dubArgs("clip.mp4", "voice.wav", "out.mp4", 6, true);
  assert.ok(mixed.includes("-filter_complex"));
  assert.equal(mixed[mixed.indexOf("-t") + 1], "6");
  // The picture is never made again, only the sound.
  assert.equal(replace[replace.indexOf("-c:v") + 1], "copy");
});

// The real thing, when an ffmpeg is at hand (bin/ here, or the main checkout's).
const ffmpeg = [
  process.env.BIN_DIR,
  path.join(process.cwd(), "bin"),
  path.join(process.cwd(), "..", "social-saver", "bin"),
]
  .filter(Boolean)
  .map((dir) => path.join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"))
  .find((p) => fs.existsSync(p));
const ffprobe = ffmpeg?.replace(/ffmpeg(\.exe)?$/, (_m, exe) => `ffprobe${exe ?? ""}`);

function info(file) {
  const r = spawnSync(ffprobe, ["-v", "error", "-show_entries", "stream=codec_type,codec_name,channels,sample_rate", "-show_entries", "format=duration", "-of", "json", file], {
    encoding: "utf8",
  });
  return JSON.parse(r.stdout);
}

// Loudness of a file's sound, in dB, from ffmpeg's own meter.
function meanVolume(file) {
  const r = spawnSync(ffmpeg, ["-hide_banner", "-nostdin", "-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
  const m = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr);
  return m ? Number(m[1]) : -Infinity;
}

test("a voice in any container becomes a short mono WAV", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dub-test-"));
  try {
    // A 14 second recording, longer than a dub may be, in the WebM a phone makes.
    const webm = path.join(dir, "voice.webm");
    const made = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=44100", "-t", "14", "-c:a", "libopus", "-y", webm]);
    assert.equal(made.status, 0);
    const wav = path.join(dir, "voice.wav");
    const r = spawnSync(ffmpeg, dubNormalizeArgs(webm, wav), { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const i = info(wav);
    const audio = i.streams.find((s) => s.codec_type === "audio");
    assert.equal(audio.channels, 1);
    assert.equal(audio.sample_rate, "48000");
    assert.ok(Number(i.format.duration) <= DUB_MAX_SECONDS + 0.2, i.format.duration);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a file with no sound is not a voice", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dub-test-"));
  try {
    const silentVideo = path.join(dir, "v.mp4");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=15", "-t", "2", "-pix_fmt", "yuv420p", "-y", silentVideo]);
    assert.notEqual(spawnSync(ffmpeg, dubNormalizeArgs(silentVideo, path.join(dir, "o.wav"))).status, 0);
    const text = path.join(dir, "notes.txt");
    fs.writeFileSync(text, "not audio at all");
    assert.notEqual(spawnSync(ffmpeg, dubNormalizeArgs(text, path.join(dir, "p.wav"))).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the voice goes on the clip, alone or over the clip's own sound", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dub-test-"));
  try {
    const source = path.join(dir, "src.mp4");
    // A loud 1000 Hz tone as the clip's own sound.
    spawnSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000",
      "-t", "8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", source,
    ]);
    const clip = path.join(dir, "clip.mp4");
    assert.equal(spawnSync(ffmpeg, clipArgs(source, clip, { start: 1, length: 5, square: true })).status, 0);

    const voice = path.join(dir, "voice.wav");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=48000", "-t", "5", "-ac", "1", "-y", voice]);

    const replaced = path.join(dir, "replaced.mp4");
    const r1 = spawnSync(ffmpeg, dubArgs(clip, voice, replaced, 5, false), { encoding: "utf8" });
    assert.equal(r1.status, 0, r1.stderr);
    const i1 = info(replaced);
    assert.ok(i1.streams.some((s) => s.codec_type === "video" && s.codec_name === "h264"));
    assert.ok(i1.streams.some((s) => s.codec_type === "audio"));
    assert.ok(Math.abs(Number(i1.format.duration) - 5) < 0.3, i1.format.duration);

    const mixed = path.join(dir, "mixed.mp4");
    const r2 = spawnSync(ffmpeg, dubArgs(clip, voice, mixed, 5, true), { encoding: "utf8" });
    assert.equal(r2.status, 0, r2.stderr);
    assert.ok(info(mixed).streams.some((s) => s.codec_type === "audio"));
    // Both are there, and neither is clipped.
    assert.ok(meanVolume(mixed) > -45);
    assert.ok(meanVolume(mixed) < 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mixing under a silent clip fails, so the caller can use the voice alone", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dub-test-"));
  try {
    const silent = path.join(dir, "silent.mp4");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=512x512:rate=30", "-t", "3", "-pix_fmt", "yuv420p", "-y", silent]);
    const voice = path.join(dir, "voice.wav");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=48000", "-t", "3", "-ac", "1", "-y", voice]);
    assert.notEqual(spawnSync(ffmpeg, dubArgs(silent, voice, path.join(dir, "m.mp4"), 3, true)).status, 0);
    assert.equal(spawnSync(ffmpeg, dubArgs(silent, voice, path.join(dir, "r.mp4"), 3, false)).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// What a visitor reads in the voice panel follows the site's writing rules.
test("the voice panel's words follow the site's writing rules", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src", "components", "VoiceDub.tsx"), "utf8");
  const words = [
    ...[...src.matchAll(/>\s*([^<>{}]*[A-Za-z][^<>{}]*)\s*</g)].map((m) => m[1]),
    ...[...src.matchAll(/"([^"\n]{20,})"/g)].map((m) => m[1]).filter((s) => /^[A-Z][a-z]+ [a-z]/.test(s)),
  ];
  assert.ok(words.length > 10);
  for (const s of words) {
    assert.equal(/[-‐-―]/.exec(s), null, `dash in: ${s}`);
    assert.doesNotMatch(s, /seamless|robust|leverage|unlock|effortless/i);
  }
});
