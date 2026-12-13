// Suno links: what is read from them, what is refused, and the page's copy.
//
// Run: node --test test/suno.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SUNO_NOTICE,
  lookUpSuno,
  songFromClip,
  songIdFromLocation,
  sunoFailure,
  sunoRef,
} from "../src/lib/suno.ts";
import { TOOL_PAGES } from "../src/lib/seo-pages.ts";

const ID = "2e0f8aa5-07af-4090-aff6-d855156aa5ab";

// The shape of the clip API's answer, cut down from a real one (2026-12-13).
function clip(over = {}) {
  return {
    id: ID,
    entity_type: "song_schema",
    status: "complete",
    title: "Helu Rudhiraya",
    display_name: "Some Creator",
    handle: "somecreator",
    audio_url: "https://studio-api.prod.suno.com/api/forbidden",
    image_url: `https://cdn2.suno.ai/image_${ID}.jpeg`,
    image_large_url: `https://cdn2.suno.ai/image_large_${ID}.jpeg`,
    is_public: false,
    is_trashed: false,
    metadata: { duration: 242.36, prompt: "[Verse]\r\nLine one\r\n", tags: "acoustic children's choir" },
    ...over,
  };
}

test("song, short, embed and playlist addresses are told apart", () => {
  assert.deepEqual(sunoRef(`https://suno.com/song/${ID}`), { kind: "song", id: ID });
  assert.deepEqual(sunoRef(`https://www.suno.com/song/${ID.toUpperCase()}?sh=abc`), { kind: "song", id: ID });
  assert.deepEqual(sunoRef(`https://app.suno.ai/song/${ID}/`), { kind: "song", id: ID });
  assert.deepEqual(sunoRef(`https://suno.com/embed/${ID}`), { kind: "song", id: ID });
  assert.deepEqual(sunoRef("https://suno.com/s/s69UhKCHrz2pStwM"), { kind: "short", code: "s69UhKCHrz2pStwM" });
  assert.deepEqual(sunoRef(`https://suno.com/playlist/${ID}`), { kind: "playlist", id: ID });
  assert.equal(sunoRef("https://suno.com/explore"), null);
  assert.equal(sunoRef(`https://notsuno.com/song/${ID}`), null);
  assert.equal(sunoRef(`https://suno.com.evil.example/song/${ID}`), null);
  assert.equal(sunoRef("not a link"), null);
});

test("a short link's redirect gives the song id, and only on Suno", () => {
  assert.equal(songIdFromLocation(`/song/${ID}?sh=s69UhKCHrz2pStwM`), ID);
  assert.equal(songIdFromLocation(`https://suno.com/song/${ID}`), ID);
  assert.equal(songIdFromLocation(`https://evil.example/song/${ID}`), null);
  assert.equal(songIdFromLocation("/explore"), null);
  assert.equal(songIdFromLocation(null), null);
});

test("a finished song gives its title, cover, lyrics and style", () => {
  const r = songFromClip(clip(), ID);
  assert.equal(r.ok, true);
  assert.equal(r.song.title, "Helu Rudhiraya");
  assert.equal(r.song.artist, "Some Creator");
  assert.equal(r.song.duration, 242.36);
  assert.equal(r.song.coverUrl, `https://cdn2.suno.ai/image_large_${ID}.jpeg`);
  assert.equal(r.song.lyrics, "[Verse]\nLine one");
  assert.equal(r.song.tags, "acoustic children's choir");
});

test("the cover is only ever this song's picture on Suno's image host", () => {
  const elsewhere = songFromClip(clip({ image_large_url: "https://evil.example/image_large.jpeg", image_url: null }), ID);
  assert.equal(elsewhere.song.coverUrl, null);
  const other = songFromClip(clip({ image_large_url: "https://cdn2.suno.ai/image_large_00000000-0000-4000-8000-000000000000.jpeg", image_url: null }), ID);
  assert.equal(other.song.coverUrl, null);
  const plain = songFromClip(clip({ image_large_url: `http://cdn2.suno.ai/image_large_${ID}.jpeg`, image_url: null }), ID);
  assert.equal(plain.song.coverUrl, null);
  // Query strings are dropped, so the saved file is the picture itself.
  const sized = songFromClip(clip({ image_large_url: `https://cdn2.suno.ai/image_large_${ID}.jpeg?width=100` }), ID);
  assert.equal(sized.song.coverUrl, `https://cdn2.suno.ai/image_large_${ID}.jpeg`);
});

test("no audio address is ever taken from the answer", () => {
  const r = songFromClip(clip({ audio_url: `https://cdn1.suno.ai/${ID}.mp3` }), ID);
  assert.equal(JSON.stringify(r.song).includes(".mp3"), false);
});

test("unfinished, deleted, other and mismatched songs are refused", () => {
  assert.deepEqual(songFromClip(clip({ status: "streaming" }), ID), { ok: false, reason: "unfinished" });
  assert.deepEqual(songFromClip(clip({ is_trashed: true }), ID), { ok: false, reason: "missing" });
  assert.deepEqual(songFromClip(clip({ entity_type: "playlist_schema" }), ID), { ok: false, reason: "not-a-song" });
  assert.deepEqual(songFromClip(clip({ id: "00000000-0000-4000-8000-000000000000" }), ID), { ok: false, reason: "missing" });
  assert.deepEqual(songFromClip(null, ID), { ok: false, reason: "missing" });
});

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push(String(url));
    for (const [prefix, answer] of routes) {
      if (String(url).startsWith(prefix)) return answer(init);
    }
    return new Response("nope", { status: 500 });
  };
  return { impl, calls };
}

test("a short link is followed to the song, then the clip is read", async () => {
  const { impl, calls } = fakeFetch([
    ["https://suno.com/s/", () => new Response(null, { status: 307, headers: { location: `/song/${ID}?sh=x` } })],
    [`https://studio-api.prod.suno.com/api/clip/${ID}`, () => Response.json(clip())],
  ]);
  const r = await lookUpSuno("https://suno.com/s/s69UhKCHrz2pStwM", impl);
  assert.equal(r.ok, true);
  assert.equal(r.song.id, ID);
  assert.equal(calls.length, 2);
});

test("lookup failures become plain reasons, never exceptions", async () => {
  const gone = fakeFetch([[`https://studio-api.prod.suno.com/api/clip/`, () => new Response("{}", { status: 404 })]]);
  assert.deepEqual(await lookUpSuno(`https://suno.com/song/${ID}`, gone.impl), { ok: false, reason: "missing" });
  const down = fakeFetch([[`https://studio-api.prod.suno.com/api/clip/`, () => new Response("", { status: 503 })]]);
  assert.deepEqual(await lookUpSuno(`https://suno.com/song/${ID}`, down.impl), { ok: false, reason: "unreachable" });
  const throws = async () => {
    throw new Error("network");
  };
  assert.deepEqual(await lookUpSuno(`https://suno.com/song/${ID}`, throws), { ok: false, reason: "unreachable" });
  const deadShort = fakeFetch([["https://suno.com/s/", () => new Response(null, { status: 404 })]]);
  assert.deepEqual(await lookUpSuno("https://suno.com/s/abcd1234", deadShort.impl), { ok: false, reason: "missing" });
  assert.deepEqual(await lookUpSuno(`https://suno.com/playlist/${ID}`), { ok: false, reason: "playlist" });
  for (const reason of ["missing", "unfinished", "playlist", "not-a-song", "bad-link", "unreachable"]) {
    const f = sunoFailure(reason);
    assert.ok(f.error.length > 20 && f.status >= 400 && f.code, reason);
  }
});

const page = TOOL_PAGES.find((t) => t.slug === "sunodownloader");

test("the Suno page exists at the address asked for and meets the length targets", () => {
  assert.ok(page);
  assert.ok(page.title.length >= 30 && page.title.length <= 62, `title ${page.title.length}`);
  assert.ok(page.description.length >= 110 && page.description.length <= 165, `description ${page.description.length}`);
  assert.equal(page.keywords[0], "suno downloader");
  assert.ok(page.faqs.length >= 5);
});

test("the Suno page reads as written by a person, and promises no audio", () => {
  const fields = [
    page.title, page.description, page.h1, page.tagline, page.answer, page.deviceNote, page.stepsHeading, SUNO_NOTICE,
    ...page.features.flatMap((f) => [f.title, f.body]),
    ...page.steps.flatMap((s) => [s.title, s.body]),
    ...page.faqs.flatMap((f) => [f.q, f.a]),
  ];
  for (const text of fields) {
    const dash = /.{0,30}[-‐-―].{0,30}/.exec(text);
    assert.equal(dash, null, `dash in "${dash?.[0]}"`);
    assert.doesNotMatch(text, /\b(delve|comprehensive|robust|leverage|seamless|unlock|elevate|furthermore|moreover)\b/i);
    assert.doesNotMatch(text, /\bno ads\b/i);
    // Suno locks the audio, so the page must never offer to save it.
    assert.doesNotMatch(text, /\b(save|download|convert)\b[^.]{0,30}\b(as )?(mp3|wav|mp4)\b/i, text);
  }
});
