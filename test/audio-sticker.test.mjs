// The WhatsApp audio sticker maker: the clip settings a visitor can send, the
// ffmpeg command they become, the clip ffmpeg actually makes, and the words
// on the page.
//
// Run: node --test test/audio-sticker.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  STICKER_MAX_SECONDS,
  STICKER_UPLOAD_MAX_BYTES,
  clipArgs,
  clipFromQuery,
  parseClip,
  stickerFilename,
} from "../src/lib/sticker-clip.ts";
import * as guide from "../src/content/audio-sticker-guide.ts";
import * as voice from "../src/content/voice-sticker-guide.ts";
import { sitePaths } from "../src/lib/site-paths.ts";

test("clip settings in range are kept, rounded to a hundredth", () => {
  assert.deepEqual(parseClip({ start: 3.14159, length: 6, square: true }), { start: 3.14, length: 6, square: true });
  assert.deepEqual(parseClip({ start: "0", length: "1", square: "0" }), { start: 0, length: 1, square: false });
  assert.deepEqual(parseClip({ start: 0, length: STICKER_MAX_SECONDS, square: false }), {
    start: 0,
    length: STICKER_MAX_SECONDS,
    square: false,
  });
});

test("clip settings out of range or of the wrong kind are refused", () => {
  const bad = [
    null,
    "start=1",
    {},
    { start: -1, length: 5, square: true },
    { start: 1, length: 0.5, square: true },
    { start: 1, length: STICKER_MAX_SECONDS + 0.1, square: true },
    { start: 1, length: 5 },
    { start: 1, length: 5, square: "yes" },
    { start: "1; rm", length: 5, square: true },
    { start: Infinity, length: 5, square: true },
    { start: 1e9, length: 5, square: true },
    { start: "", length: 5, square: true },
    { start: 1, length: "-5", square: true },
  ];
  for (const raw of bad) assert.equal(parseClip(raw), null, JSON.stringify(raw));
});

test("the upload reads the same settings from its query string", () => {
  assert.deepEqual(clipFromQuery(new URLSearchParams("start=2.5&length=4&square=1&name=x.mp4")), {
    start: 2.5,
    length: 4,
    square: true,
  });
  assert.equal(clipFromQuery(new URLSearchParams("start=2.5&length=40&square=1")), null);
  assert.equal(clipFromQuery(new URLSearchParams("length=4&square=1")), null);
});

test("the square can sit anywhere along the picture, and the middle is the default", () => {
  assert.deepEqual(parseClip({ start: 1, length: 4, square: true, cropAt: 0.25 }), {
    start: 1,
    length: 4,
    square: true,
    cropAt: 0.25,
  });
  assert.deepEqual(parseClip({ start: 1, length: 4, square: true, cropAt: "0.5" }), { start: 1, length: 4, square: true });
  // Without a square there is nothing to place.
  assert.deepEqual(parseClip({ start: 1, length: 4, square: false, cropAt: 0 }), { start: 1, length: 4, square: false });
  for (const cropAt of [-0.1, 1.1, "top", "", Infinity, "0.2; rm"]) {
    assert.equal(parseClip({ start: 1, length: 4, square: true, cropAt }), null, String(cropAt));
  }
  assert.deepEqual(clipFromQuery(new URLSearchParams("start=0&length=3&square=1&crop=0")), {
    start: 0,
    length: 3,
    square: true,
    cropAt: 0,
  });
  const vf = (clip) => {
    const args = clipArgs("a", "b", clip);
    return args[args.indexOf("-vf") + 1];
  };
  assert.ok(vf({ start: 0, length: 3, square: true, cropAt: 0 }).startsWith("crop=min(iw\\,ih):min(iw\\,ih):(iw-ow)*0:(ih-oh)*0,scale=512:512"));
  assert.ok(vf({ start: 0, length: 3, square: true, cropAt: 0.8 }).includes(":(iw-ow)*0.8:(ih-oh)*0.8,"));
  assert.ok(vf({ start: 0, length: 3, square: true }).startsWith("crop=min(iw\\,ih):min(iw\\,ih),scale"));
});

test("the ffmpeg command takes the paths and numbers as separate arguments", () => {
  const args = clipArgs("/tmp/job/in put.mp4", "/tmp/job/sticker.mp4", { start: 12.5, length: 6, square: true });
  assert.equal(args[args.indexOf("-i") + 1], "/tmp/job/in put.mp4");
  assert.equal(args.at(-1), "/tmp/job/sticker.mp4");
  assert.equal(args[args.indexOf("-ss") + 1], "12.5");
  assert.equal(args[args.indexOf("-t") + 1], "6");
  // Seeking before the input is what keeps a clip deep in a long video fast.
  assert.ok(args.indexOf("-ss") < args.indexOf("-i"));
  const vf = args[args.indexOf("-vf") + 1];
  assert.match(vf, /^crop=min\(iw\\,ih\):min\(iw\\,ih\),scale=512:512/);
  // Sound is optional, picture is not.
  assert.ok(args.includes("0:a:0?"));
  assert.ok(args.includes("0:v:0"));
  const whole = clipArgs("a", "b", { start: 0, length: 3, square: false });
  assert.doesNotMatch(whole[whole.indexOf("-vf") + 1], /crop/);
});

test("the saved clip is named after the video, without characters a phone refuses", () => {
  assert.equal(stickerFilename("Funny cat"), "Funny cat sticker.mp4");
  assert.equal(stickerFilename('a/b:c*d?"e<f>g|h'), "a_b_c_d_e_f_g_h sticker.mp4");
  assert.equal(stickerFilename("   "), "clip sticker.mp4");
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

function probe(file) {
  const r = spawnSync(ffprobe, ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-show_entries", "format=duration", "-of", "json", file], {
    encoding: "utf8",
  });
  return JSON.parse(r.stdout);
}

test("ffmpeg makes a 512 square clip with sound from a tall phone video", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-test-"));
  try {
    const input = path.join(dir, "tall.mp4");
    const made = spawnSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
      "-t", "12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", input,
    ]);
    assert.equal(made.status, 0);
    const out = path.join(dir, "sticker.mp4");
    const r = spawnSync(ffmpeg, clipArgs(input, out, { start: 4, length: 5, square: true }), { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const info = probe(out);
    const video = info.streams.find((s) => s.codec_type === "video");
    assert.deepEqual([video.width, video.height], [512, 512]);
    assert.ok(info.streams.some((s) => s.codec_type === "audio"), "the sound was lost");
    assert.ok(Math.abs(Number(info.format.duration) - 5) < 0.2, info.format.duration);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a moved square cuts a different part of a tall video", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-test-"));
  try {
    const input = path.join(dir, "tall.mp4");
    const made = spawnSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=30",
      "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", input,
    ]);
    assert.equal(made.status, 0);
    const firstFrame = (at) => {
      const out = path.join(dir, `at-${at}.mp4`);
      const r = spawnSync(ffmpeg, clipArgs(input, out, { start: 0, length: 1, square: true, cropAt: at }), { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      const video = probe(out).streams.find((s) => s.codec_type === "video");
      assert.deepEqual([video.width, video.height], [512, 512]);
      return spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", out, "-frames:v", "1", "-f", "md5", "-"], {
        encoding: "utf8",
      }).stdout.trim();
    };
    const top = firstFrame(0);
    const bottom = firstFrame(1);
    assert.match(top, /^MD5=/);
    assert.notEqual(top, bottom);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a silent video still makes a clip, and an audio file does not", { skip: !ffmpeg && "no ffmpeg" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sticker-test-"));
  try {
    const silent = path.join(dir, "silent.mp4");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", "-t", "4", "-pix_fmt", "yuv420p", "-y", silent]);
    const out = path.join(dir, "a.mp4");
    assert.equal(spawnSync(ffmpeg, clipArgs(silent, out, { start: 1, length: 2, square: false })).status, 0);
    const video = probe(out).streams.find((s) => s.codec_type === "video");
    assert.deepEqual([video.width, video.height], [512, 288]);

    const song = path.join(dir, "song.m4a");
    spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=300", "-t", "3", "-y", song]);
    assert.notEqual(spawnSync(ffmpeg, clipArgs(song, path.join(dir, "b.mp4"), { start: 0, length: 2, square: true })).status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const BANNED = [
  "delve", "comprehensive", "robust", "leverage", "utilize", "seamless", "in today's", "landscape",
  "game changer", "unlock", "elevate", "furthermore", "moreover", "it is worth noting", "in conclusion", "dive into",
];

function strings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out);
  return out;
}

// Everything a visitor reads: the guide, plus the words in the tool itself.
const pageText = [
  ...strings([
    guide.AUDIO_STICKER_META.title,
    guide.AUDIO_STICKER_META.description,
    guide.AUDIO_STICKER_HERO,
    guide.AUDIO_STICKER_QUICK_STEPS,
    guide.AUDIO_STICKER_STEPS,
    // Section ids are anchors in the address, like the slug, not words on the page.
    guide.AUDIO_STICKER_GUIDE.map(({ id: _id, ...words }) => words),
    guide.AUDIO_STICKER_FAQS,
    // The voice page, which has its own words.
    voice.VOICE_STICKER_META.title,
    voice.VOICE_STICKER_META.description,
    voice.VOICE_STICKER_HERO,
    voice.VOICE_STICKER_QUICK_STEPS,
    voice.VOICE_STICKER_STEPS,
    voice.VOICE_STICKER_GUIDE.map(({ id: _id, ...words }) => words),
    voice.VOICE_STICKER_FAQS,
  ]),
  // The words written straight into the page and its parts.
  ...[
    ["src", "components", "StickerMaker.tsx"],
    ["src", "components", "StickerChatPreview.tsx"],
    ["src", "components", "StickerPage.tsx"],
    ["src", "components", "VoiceDub.tsx"],
    ["src", "app", "whatsapp-audio-sticker-maker", "page.tsx"],
    ["src", "app", "whatsapp-voice-sticker-maker", "page.tsx"],
  ].flatMap((parts) =>
    [...fs.readFileSync(path.join(process.cwd(), ...parts), "utf8").matchAll(/>\s*([^<>{}]*[A-Za-z][^<>{}]*)\s*</g)].map(
      (m) => m[1],
    ),
  ),
];

test("the page's words follow the site's writing rules", () => {
  for (const s of pageText) {
    const dash = /.{0,30}[-‐-―].{0,30}/.exec(s);
    assert.equal(dash, null, `dash in: "${dash?.[0]}"`);
    for (const word of BANNED) assert.ok(!s.toLowerCase().includes(word), `"${word}" in: ${s.slice(0, 80)}`);
  }
  const all = pageText.join("\n");
  assert.doesNotMatch(all, /no ads|ad free|without ads/i);
  assert.doesNotMatch(all, /Save as MP3/i);
  assert.doesNotMatch(all, /\bThreads\b/);
});

const pages = [
  {
    name: "audio",
    meta: guide.AUDIO_STICKER_META,
    quick: guide.AUDIO_STICKER_QUICK_STEPS,
    faqs: guide.AUDIO_STICKER_FAQS,
    sections: guide.AUDIO_STICKER_GUIDE,
    steps: guide.AUDIO_STICKER_STEPS,
  },
  {
    name: "voice",
    meta: voice.VOICE_STICKER_META,
    quick: voice.VOICE_STICKER_QUICK_STEPS,
    faqs: voice.VOICE_STICKER_FAQS,
    sections: voice.VOICE_STICKER_GUIDE,
    steps: voice.VOICE_STICKER_STEPS,
  },
];

test("each page has a search title, description and answers worth showing", () => {
  for (const p of pages) {
    const { title, description } = p.meta;
    assert.ok(title.length >= 30 && title.length <= 62, `${p.name} title ${title.length}`);
    assert.ok(description.length >= 110 && description.length <= 165, `${p.name} description ${description.length}`);
    assert.ok(p.meta.keywords.length >= 5, p.name);
    // The quick steps under the tool stay quick: a handful, a few words each.
    assert.ok(p.quick.length >= 4 && p.quick.length <= 7, p.name);
    for (const step of p.quick) assert.ok(step.split(" ").length <= 7, step);
    assert.equal(p.steps.length, 3, p.name);
    assert.ok(p.faqs.length >= 5, p.name);
    const ids = p.sections.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, p.name);
    for (const f of p.faqs) assert.ok(f.q.endsWith("?") && f.a.length > 40, f.q);
  }
  // The tool's "joining the beta" link lands on this section.
  assert.ok(guide.AUDIO_STICKER_GUIDE.some((s) => s.id === "beta"));
  for (const s of guide.AUDIO_STICKER_SOURCES) assert.match(s.href, /^https:\/\//);
});

test("the two pages do not repeat each other, and point to each other", () => {
  // Two different searches, so two different pages: no shared question.
  const audioQuestions = new Set(guide.AUDIO_STICKER_FAQS.map((f) => f.q));
  for (const f of voice.VOICE_STICKER_FAQS) assert.ok(!audioQuestions.has(f.q), `same question on both pages: ${f.q}`);
  assert.notEqual(guide.AUDIO_STICKER_META.title, voice.VOICE_STICKER_META.title);
  assert.notEqual(guide.AUDIO_STICKER_META.description, voice.VOICE_STICKER_META.description);
  assert.notEqual(guide.AUDIO_STICKER_PATH, voice.VOICE_STICKER_PATH);
  const root = process.cwd();
  const audioPage = fs.readFileSync(path.join(root, "src", "app", "whatsapp-audio-sticker-maker", "page.tsx"), "utf8");
  const voicePage = fs.readFileSync(path.join(root, "src", "app", "whatsapp-voice-sticker-maker", "page.tsx"), "utf8");
  assert.ok(audioPage.includes("VOICE_STICKER_PATH"));
  assert.ok(voicePage.includes("AUDIO_STICKER_PATH"));
  // The voice page opens with Your voice already chosen.
  assert.match(voicePage, /initialSound:\s*"dub"/);
  // Each page has its own share card.
  for (const slug of [guide.AUDIO_STICKER_SLUG, voice.VOICE_STICKER_SLUG]) {
    assert.ok(fs.existsSync(path.join(root, "src", "app", slug, "opengraph-image.tsx")), slug);
  }
});

test("the dub is described on the audio page, so it can be found there", () => {
  const all = JSON.stringify([guide.AUDIO_STICKER_GUIDE, guide.AUDIO_STICKER_FAQS, guide.AUDIO_STICKER_META]).toLowerCase();
  assert.ok(all.includes("your own voice"));
  assert.ok(guide.AUDIO_STICKER_GUIDE.some((s) => s.id === "dub"));
});

test("both pages are listed for search engines and IndexNow", () => {
  const sitemap = fs.readFileSync(path.join(process.cwd(), "src", "app", "sitemap.ts"), "utf8");
  const footer = fs.readFileSync(path.join(process.cwd(), "src", "components", "Footer.tsx"), "utf8");
  for (const p of [guide.AUDIO_STICKER_PATH, voice.VOICE_STICKER_PATH]) {
    assert.ok(sitePaths([], []).includes(p), p);
    assert.ok(sitemap.includes(`"${p}"`), p);
    assert.ok(footer.includes(`"${p}"`), `${p} is linked from every page's footer`);
  }
});

test("uploads skip the proxy, which would cut a video off at 10 MB", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src", "proxy.ts"), "utf8");
  assert.match(src, /\(\?!_next\/static\|[^)]*api\/sticker\/upload\|/);
  assert.ok(STICKER_UPLOAD_MAX_BYTES > 10 * 1024 * 1024);
});
