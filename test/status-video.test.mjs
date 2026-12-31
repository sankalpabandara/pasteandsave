// The WhatsApp Status video compressor: how videos are cut and sized, the
// square pixel tag, and the page's words and links.
//
// Run: node --test test/status-video.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  STATUS_AUDIO_KBPS,
  STATUS_MAX_BYTES,
  STATUS_MAX_SECONDS,
  STATUS_PART_SECONDS,
  STATUS_PRESETS,
  cropFor,
  splitParts,
  squarePixelSps,
  tagSquarePixels,
  videoBitrate,
} from "../src/lib/status-clip.ts";
import * as guide from "../src/content/status-video-guide.ts";
import { sitePaths } from "../src/lib/site-paths.ts";

const read = (p) => fs.readFileSync(p, "utf8");

test("a video is cut into parts that follow on and never pass the chosen length", () => {
  for (const length of STATUS_PART_SECONDS) {
    for (const duration of [0.4, 5, 29.9, 30, 31, 47, 60, 61, 90, 299, 300, 4000]) {
      const parts = splitParts(duration, length);
      assert.equal(parts[0].start, 0);
      parts.forEach((p, i) => {
        assert.ok(p.end > p.start && p.end - p.start <= length, `${duration}s in ${length}s parts`);
        if (i) assert.equal(p.start, parts[i - 1].end);
      });
      const covered = Math.min(duration, STATUS_MAX_SECONDS);
      assert.ok(covered - parts.at(-1).end < 0.05, `${duration}s: nothing is lost at the end`);
      if (parts.length > 1) assert.ok(parts.at(-1).end - parts.at(-1).start >= 1.99, "no tiny last part");
    }
  }
});

test("every part fits under the size limit with its sound", () => {
  for (const preset of Object.values(STATUS_PRESETS)) {
    for (const seconds of [1, 15, 29.8, 59.8]) {
      const bits = (videoBitrate(preset, seconds) + STATUS_AUDIO_KBPS * 1000) * seconds;
      assert.ok(bits / 8 < STATUS_MAX_BYTES * 0.95);
      assert.ok(videoBitrate(preset, seconds) <= preset.maxKbps * 1000);
    }
  }
});

test("the crop trims an upright video a little and leaves a wide one whole", () => {
  const hd = STATUS_PRESETS["1080"];
  const upright = cropFor(hd, 1080, 1920);
  assert.equal(upright.width, 1080);
  assert.equal(upright.height, 1800);
  assert.equal(upright.top, 60);
  assert.deepEqual(cropFor(hd, 1920, 1080), { left: 0, top: 0, width: 1920, height: 1080 });
  // On 720x1280, already 9:16, nothing is cut.
  assert.deepEqual(cropFor(STATUS_PRESETS["720"], 1080, 1920), { left: 0, top: 0, width: 1080, height: 1920 });
});

// Bits as text, padded to whole bytes, and back.
const pack = (bits) => {
  const t = bits.replace(/ /g, "");
  return Uint8Array.from(t.padEnd(Math.ceil(t.length / 8) * 8, "0").match(/.{8}/g), (b) => parseInt(b, 2));
};
const hex = (t) => Uint8Array.from(t.match(/../g), (b) => parseInt(b, 16));
const toHex = (b) => Buffer.from(b).toString("hex");

test("a header without a pixel shape gets one", () => {
  // Baseline, 320x240, nothing after the picture size.
  const start = "01100111 01000010 11000000 00011110 1 1 011 010 0 000010100 0001111 1 1 0";
  assert.equal(
    toHex(squarePixelSps(pack(start + "0 1"))),
    toHex(pack(start + "1 1 00000001 00000000 1")),
  );
});

test("headers from real encoders keep everything else", () => {
  // Written by Windows' own encoder, 1152x1920: extra part there, no pixel shape.
  const windows = hex("6742c02a95a01200f1a10000030001000003003c0da08846a0");
  const tagged = squarePixelSps(windows);
  assert.notEqual(toHex(tagged), toHex(windows));
  assert.equal(toHex(squarePixelSps(tagged)), toHex(tagged), "tagging twice changes nothing");
  // Written by x264 with square pixels already set.
  const x264 = hex("6764001facd940b40a1b0110000003001000000303c0f1831960");
  assert.equal(toHex(squarePixelSps(x264)), toHex(x264));
});

const box = (type, ...body) => {
  const b = Buffer.concat(body.map((x) => Buffer.from(x)));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(b.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, b]);
};
const u32 = (...n) => Buffer.concat(n.map((x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b; }));

test("tagging an MP4 keeps the index pointing at the picture data", () => {
  const sps = hex("6742c02a95a01200f1a10000030001000003003c0da08846a0");
  const make = (offset) => {
    const avcC = box("avcC", [1, 0x42, 0xc0, 0x2a, 0xff, 0xe1, 0, sps.length], sps, [1, 0, 2, 0x68, 0xce]);
    const stsd = box("stsd", u32(0, 1), box("avc1", Buffer.alloc(78), avcC));
    const stbl = box("stbl", stsd, box("stco", u32(0, 1, offset)));
    return box("moov", box("trak", box("mdia", box("minf", stbl))));
  };
  const ftyp = box("ftyp", Buffer.from("isom"), u32(512));
  const at = ftyp.length + make(0).length + 8;
  const file = Buffer.concat([ftyp, make(at), box("mdat", Buffer.from("PICTURE"))]);
  const out = Buffer.from(tagSquarePixels(new Uint8Array(file)));
  const offset = out.readUInt32BE(out.indexOf("stco") + 12);
  assert.equal(out.toString("latin1", offset, offset + 7), "PICTURE");
  const pasp = out.indexOf("pasp");
  assert.deepEqual([out.readUInt32BE(pasp + 4), out.readUInt32BE(pasp + 8)], [1, 1]);
  assert.ok(out.includes(Buffer.from(squarePixelSps(sps))));
  assert.throws(() => tagSquarePixels(new Uint8Array(20)));
});

test("the page's words follow the site's writing rules and promise nothing WhatsApp decides", () => {
  const words = [];
  const walk = (v, key) => {
    if (typeof v === "string") { if (key !== "id" && !v.startsWith("/")) words.push(v); }
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk({ ...guide, STATUS_VIDEO_SLUG: null }, "");
  for (const f of ["src/components/StatusVideoMaker.tsx", "src/app/whatsapp-status-video-compressor/page.tsx"]) {
    for (const m of read(f).matchAll(/>\s*([^<>{}]*[A-Za-z][^<>{}]*)\s*</g)) if (!/[=;]/.test(m[1])) words.push(m[1]);
  }
  // The messages the tool shows when something goes wrong.
  for (const m of read("src/lib/status-encoder.ts").matchAll(/"([A-Z][^"]+\.)"/g)) words.push(m[1]);
  assert.ok(words.length > 60);
  for (const w of words) {
    assert.doesNotMatch(w, /[-\u2010-\u2015]/, w);
    assert.doesNotMatch(w, /no ads|ad free|without ads|seamless|robust|unlock|elevate|landscape/i, w);
    assert.doesNotMatch(w, /guarantee|never blurry|always sharp/i, w);
  }
  const all = words.join("\n");
  assert.match(all, /We cannot promise that/);
});

test("the numbers in the guide are the ones in the code", () => {
  const text = JSON.stringify(guide);
  const hd = STATUS_PRESETS["1080"];
  const sd = STATUS_PRESETS["720"];
  assert.ok(text.includes(`${hd.width} by ${hd.height}`));
  assert.ok(text.includes(`${sd.width} by ${sd.height}`));
  assert.ok(text.includes(`under ${STATUS_MAX_BYTES / 1e6} MB`));
  assert.ok(text.includes(`first ${STATUS_MAX_SECONDS / 60} minutes`));
  const { title, description } = guide.STATUS_VIDEO_META;
  assert.ok(title.length >= 30 && title.length <= 62, String(title.length));
  assert.ok(description.length >= 110 && description.length <= 165, String(description.length));
});

test("the page is listed for search engines, linked, and has its share card and agent view", () => {
  const p = guide.STATUS_VIDEO_PATH;
  assert.ok(sitePaths([], []).includes(p));
  for (const f of ["src/app/sitemap.ts", "src/components/Footer.tsx", "src/components/StickerPage.tsx"]) {
    assert.ok(read(f).includes(`"${p}"`), f);
  }
  assert.ok(fs.existsSync(`src/app${p}/opengraph-image.tsx`));
  assert.match(read("src/lib/agent-view.ts"), /rest === STATUS_VIDEO_PATH/);
});
