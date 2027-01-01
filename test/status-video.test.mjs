// The WhatsApp Status video compressor: how videos are cut and sized, the
// square pixel tag, and the page's words and links.
//
// Run: node --test test/status-video.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  STATUS_CAPTION_MAX,
  STATUS_CLIP_RULES,
  STATUS_MAX_BYTES,
  STATUS_MAX_PARTS,
  STATUS_MAX_SECONDS,
  STATUS_PART_SECONDS,
  STATUS_MAX_TOTAL_BYTES,
  STATUS_PRESETS,
  cleanCaption,
  clipPreset,
  clipRate,
  cutPieces,
  partBytes,
  placePicture,
  splitParts,
  squarePixelSps,
  tagSquarePixels,
  videoBitrate,
} from "../src/lib/status-clip.ts";
import * as guide from "../src/content/status-video-guide.ts";
import { copyPlane, difference, isTelling, looksFor } from "../src/lib/status-frames.ts";
import { sitePaths } from "../src/lib/site-paths.ts";

const read = (p) => fs.readFileSync(p, "utf8");

test("a video is cut into parts that follow on, run at most two seconds over, and leave no tiny one", () => {
  for (const length of STATUS_PART_SECONDS) {
    for (const duration of [0.4, 5, 29.9, 30, 31, 32.1, 47, 60, 61, 62.5, 64.5, 90, 94, 96.1, 299, 300, 4000]) {
      const parts = splitParts(duration, length);
      assert.equal(parts[0].start, 0);
      assert.ok(parts.length <= STATUS_MAX_PARTS);
      parts.forEach((p, i) => {
        assert.ok(p.end > p.start && p.end - p.start <= length + 2.01, `${duration}s in ${length}s parts`);
        assert.ok(p.end - p.start < STATUS_CLIP_RULES.maxSeconds);
        if (i) assert.equal(p.start, parts[i - 1].end);
      });
      const covered = Math.min(duration, STATUS_MAX_SECONDS);
      assert.ok(covered - parts.at(-1).end < 0.05, `${duration}s: nothing is lost at the end`);
      if (parts.length > 1) assert.ok(parts.at(-1).end - parts.at(-1).start >= 1.99, "no tiny last part");
    }
  }
});

test("a minute and a half makes three half minutes, even when it runs a little over", () => {
  const lengths = (duration, part) => splitParts(duration, part).map((p) => Math.round(p.end - p.start));
  for (const duration of [89.9, 90, 90.4, 91.5]) assert.equal(splitParts(duration, 30).length, 3, String(duration));
  assert.deepEqual(lengths(90, 30), [30, 30, 30]);
  assert.deepEqual(lengths(90, 60), [60, 30]);
  assert.deepEqual(lengths(120.3, 60), [60, 60]);
  assert.deepEqual(lengths(300, 60), [60, 60, 60, 60, 60]);
  assert.equal(STATUS_PART_SECONDS[0], 60, "the suggested length comes first");
});

test("every part fits under the size limit with its sound, and all of them in a phone's memory", () => {
  for (const preset of Object.values(STATUS_PRESETS)) {
    for (const whole of [1, 15, 32, 62, 90, 120, 200, 300]) {
      for (const length of STATUS_PART_SECONDS) {
        const sizes = splitParts(whole, length).map((p) => partBytes(preset, p.end - p.start, whole));
        assert.ok(Math.max(...sizes) < STATUS_MAX_BYTES * 0.95, `${whole} s`);
        assert.ok(sizes.reduce((a, b) => a + b) < STATUS_MAX_TOTAL_BYTES * 0.95, `${whole} s`);
      }
    }
  }
});

test("a part gets as much data as its quality asks for, as long as there is room", () => {
  const { max, 1080: hd, 720: sd } = STATUS_PRESETS;
  const mbps = (preset, seconds, whole = seconds) => videoBitrate(preset, seconds, whole) / 1e6;
  assert.equal(mbps(max, 25), 14);
  assert.ok(mbps(max, 30, 90) > 12);
  assert.equal(mbps(hd, 30, 90), 9);
  assert.equal(mbps(sd, 60, 300), 3);
  // A whole minute, and the longest video, still get more than the 6 Mbps that
  // came through on other people's phones.
  for (const preset of [max, hd]) for (const seconds of [30, 60]) assert.ok(mbps(preset, seconds, 300) > 6);
});

test("Highest leaves no strips beside an upright video, and a wide one keeps the wider clip", () => {
  const { width, height } = clipPreset("max", 1080, 1920);
  assert.deepEqual(placePicture({ width, height }, 1080, 1920), { left: 0, top: 0, width: 1080, height: 1920 });
  for (const [w, h] of [[2160, 3840], [720, 1280], [1080, 2340], [1080, 1080], [1080, 1350]]) assert.equal(clipPreset("max", w, h).width, 1080, `${w}x${h}`);
  for (const [w, h] of [[1920, 1080], [3840, 2160], [2160, 2160], [1100, 1920]]) assert.equal(clipPreset("max", w, h).width, 1152, `${w}x${h}`);
  for (const quality of ["1080", "720"]) assert.equal(clipPreset(quality, 1920, 1080), STATUS_PRESETS[quality]);
});

test("the whole picture is kept in its own shape, and an ordinary upright one pixel for pixel", () => {
  const { max, 1080: hd, 720: sd } = STATUS_PRESETS;
  assert.deepEqual(placePicture(hd, 1080, 1920), { left: 36, top: 0, width: 1080, height: 1920 });
  assert.deepEqual(placePicture(sd, 1080, 1920), { left: 0, top: 0, width: 720, height: 1280 });
  for (const preset of [max, hd, sd]) {
    for (const [w, h] of [[1080, 1920], [2160, 3840], [1920, 1080], [3840, 2160], [1080, 1080], [1080, 2340], [478, 850], [853, 480], [64, 48]]) {
      const p = placePicture(preset, w, h);
      for (const n of Object.values(p)) assert.equal(n % 2, 0, "even, as H.264 needs");
      assert.ok(p.left >= 0 && p.top >= 0 && p.left + p.width <= preset.width && p.top + p.height <= preset.height);
      assert.ok(Math.abs(p.width / w / (p.height / h) - 1) < 0.01, `${w}x${h} is not stretched`);
      assert.ok(p.width > preset.width - 4 || p.height > preset.height - 4 || (p.width === w && p.height === h), "as large as it fits");
    }
  }
});

test("a video keeps its speed up to 30 frames a second, and faster ones drop evenly", () => {
  for (const [from, to] of [[23.976, 23.976], [24, 24], [25, 25], [29.97, 29.97], [30, 30], [50, 25], [59.94, 30], [60, 30], [120, 30], [240, 30], [29.3, 30], [24.3, 24], [12, 30]]) {
    assert.equal(clipRate(from), to, String(from));
  }
});

test("a plane of the picture is copied upright whichever way the phone was held", () => {
  // Three wide, two high, in rows four apart.
  const from = { data: Uint8Array.of(1, 2, 3, 0, 4, 5, 6, 0), offset: 0, stride: 4, step: 1 };
  const turned = (turn, columns) => {
    const to = new Uint8Array(6);
    copyPlane(from, 3, 2, turn, { data: to, offset: 0, stride: columns, step: 1 });
    return [...to].join("");
  };
  assert.equal(turned(0, 3), "123456");
  assert.equal(turned(90, 2), "415263");
  assert.equal(turned(180, 3), "654321");
  assert.equal(turned(270, 2), "362514");
  // Every second byte, as the two colours are woven together.
  const woven = new Uint8Array(6);
  copyPlane({ data: Uint8Array.of(1, 9, 2, 9, 3, 9), offset: 0, stride: 6, step: 2 }, 3, 1, 0, { data: woven, offset: 1, stride: 6, step: 2 });
  assert.deepEqual([...woven], [0, 1, 0, 2, 0, 3]);
});

test("a clip is sent in pieces that cover it once, the small ones last", () => {
  for (const sizes of [[1], [399_999], [4_600_000], [38_900_000], [49_999_999, 21_000_001], Array(5).fill(49_000_000), Array(10).fill(25_000_000)]) {
    const pieces = cutPieces(sizes);
    sizes.forEach((size, i) => {
      let at = 0;
      for (const p of pieces.filter((p) => p.part === i + 1)) {
        assert.equal(p.start, at);
        assert.ok(p.end > p.start);
        at = p.end;
      }
      assert.equal(at, size);
    });
    const heavy = pieces.map((p) => p.end - p.start);
    assert.ok(pieces.length <= 100, `${pieces.length} requests`);
    assert.ok(Math.max(...heavy) < 5_000_000 && heavy.at(-1) <= 600_000, String(heavy));
  }
});

test("the table for the graphics chip gives what the filter gives in full", () => {
  const filter = (x) => (Math.abs(x) >= 2 ? 0 : (1.5625 * (0.4 * x * x - 1) ** 2 - 0.5625) * (0.25 * x * x - 1) ** 2);
  for (const [from, to] of [[3840, 1920], [2160, 1080], [1280, 1920], [1920, 1280], [850, 1920], [1920, 648], [1080, 1080]]) {
    const line = Array.from({ length: from }, (_, i) => 0.5 + 0.5 * Math.sin(i * i * 0.37));
    const between = (x) => line[Math.floor(x)] * (1 - (x % 1)) + (line[Math.floor(x) + 1] ?? 0) * (x % 1);
    const wide = Math.max(1, from / to);
    const { count, table } = looksFor(from, to);
    for (let at = 0; at < to; at += 5) {
      let made = 0;
      for (let i = (at * count) * 2; i < (at + 1) * count * 2; i += 2) made += table[i + 1] * between(table[i]);
      const centre = ((at + 0.5) * from) / to - 0.5;
      let sum = 0;
      let all = 0;
      for (let i = Math.floor(centre - 2 * wide); i <= centre + 2 * wide + 1; i++) {
        const weight = filter((i - centre) / wide);
        sum += weight * line[Math.min(from - 1, Math.max(0, i))];
        all += weight;
      }
      assert.ok(Math.abs(made - sum / all) < 0.0005, `${from} to ${to}, dot ${at}`);
    }
  }
});

test("a picture that could hide a mistake is not taken as proof", () => {
  const place = { left: 4, top: 0, width: 68, height: 102 };
  const make = (dot) => {
    const picture = new Uint8Array(76 * 102 * 1.5).fill(16);
    for (let y = 0; y < 102; y++) for (let x = 0; x < 68; x++) picture[y * 76 + 4 + x] = dot(x, y);
    return picture;
  };
  assert.equal(isTelling(make(() => 90), 76, place), false, "plain");
  assert.equal(isTelling(make((x) => 3 * x), 76, place), false, "the same upside down");
  assert.equal(isTelling(make((x, y) => 2 * y), 76, place), false, "the same mirrored");
  assert.equal(isTelling(make((x, y) => x + y), 76, place), true);
  assert.equal(difference(make((x, y) => x + y), make((x, y) => x + y)), 0);
  assert.ok(difference(make((x, y) => x + y), make((x, y) => 67 - x + y)) > 4);
  assert.ok(difference(make((x, y) => x + y), make(() => 16)) > 4);
});

test("a caption is cleaned and never cut inside an emoji", () => {
  assert.equal(cleanCaption("  Kandy\r\n\r\n\r\n\r\nday\u0000 one 😀 "), "Kandy\n\nday  one 😀");
  assert.equal([...cleanCaption("😀".repeat(2000))].length, STATUS_CAPTION_MAX);
  for (const nothing of [undefined, null, 5, {}, "   "]) assert.equal(cleanCaption(nothing), "");
  assert.equal(cleanCaption("සිංහල සහ العربية"), "සිංහල සහ العربية");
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
  for (const preset of Object.values(STATUS_PRESETS)) {
    assert.ok(text.includes(`${Math.round(partBytes(preset, 30, 30) / 1e6)} MB`), `half a minute at ${preset.maxKbps}`);
    assert.ok(text.includes(`${preset.width} by ${preset.height}`));
  }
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
