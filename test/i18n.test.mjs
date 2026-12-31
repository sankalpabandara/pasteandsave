// The translated text in src/i18n, checked against the rules the English copy
// follows and against claims that have been wrong before.
//
// Run: node --test test/i18n.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import * as en from "../src/i18n/en.ts";
import * as es from "../src/i18n/es.ts";
import * as pt from "../src/i18n/pt.ts";
import * as id from "../src/i18n/id.ts";
import { TOOL_PAGES } from "../src/lib/seo-pages.ts";
import { DEFAULT_LOCALE, LOCALES } from "../src/lib/i18n.ts";
import nextConfig from "../next.config.ts";
import fs from "node:fs";
import path from "node:path";

const LANGUAGES = { es, pt, id };
// The platform pages that exist in every language (TRANSLATED_PATHS in src/lib/i18n.ts).
const TRANSLATED_TOOLS = ["youtube-video-downloader", "tiktok-video-downloader", "instagram-video-downloader", "facebook-video-downloader"];

/** Every string inside a value, however deeply nested. */
function strings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out);
  return out;
}

/** The shape of a value: its keys all the way down, with array lengths ignored. */
function shape(value) {
  if (Array.isArray(value)) return value.length ? [shape(value[0])] : [];
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, shape(value[k])]));
  }
  return typeof value;
}

test("every language has every piece of text the English site has", () => {
  for (const [lang, m] of Object.entries(LANGUAGES)) {
    const ours = shape(m.dict);
    const english = shape(en.dict);
    for (const section of Object.keys(english)) {
      assert.deepEqual(Object.keys(ours[section] ?? {}), Object.keys(english[section]), `${lang}.${section}`);
    }
  }
});

test("no dashes or hyphens in the translated text", () => {
  for (const [lang, m] of Object.entries(LANGUAGES)) {
    // DB-IP is the geolocation provider's real name, credited in the footer.
    for (const s of strings([m.dict, m.tools, m.toolNames]).map((t) => t.replace(/DB-IP/g, ""))) {
      const hit = /.{0,30}[-‐-―].{0,30}/.exec(s);
      assert.equal(hit, null, `${lang}: "${hit?.[0]}"`);
    }
  }
});

test("no language promises Threads, which the downloader cannot read", () => {
  for (const [lang, m] of Object.entries({ en, ...LANGUAGES })) {
    const all = strings([m.dict, m.tools ?? {}, m.toolNames ?? {}]).join("\n");
    assert.doesNotMatch(all, /\bThreads\b/, lang);
    assert.ok(!("threads-video-downloader" in (m.toolNames ?? {})), `${lang} still names a Threads page`);
  }
  assert.ok(!TOOL_PAGES.some((t) => /threads/i.test(t.slug)));
});

test("no page tells people to press a Save as MP3 button, which does not exist", () => {
  // The downloader has an Audio tab with MP3 and M4A rows, nothing else.
  const all = strings([en.dict, TOOL_PAGES]).join("\n");
  assert.doesNotMatch(all, /Save as MP3/i);
});

test("each translated platform page answers its question in its own language", () => {
  for (const [lang, m] of Object.entries(LANGUAGES)) {
    for (const slug of TRANSLATED_TOOLS) {
      const copy = m.tools[slug];
      assert.ok(copy, `${lang} has no copy for ${slug}`);
      assert.ok(copy.answer && copy.answer.length >= 150, `${lang} ${slug} answer`);
      assert.ok(copy.title.length >= 30 && copy.title.length <= 62, `${lang} ${slug} title ${copy.title.length}`);
      assert.ok(
        copy.description.length >= 110 && copy.description.length <= 165,
        `${lang} ${slug} description ${copy.description.length}`,
      );
      assert.ok(copy.faqs.length >= 5, `${lang} ${slug} faqs`);
    }
    const d = m.dict.meta.homeDescription.length;
    assert.ok(d >= 110 && d <= 165, `${lang} home description ${d}`);
  }
});

test("every language prefix is mapped by next.config, for every language there is", async () => {
  // A rewrite from proxy.ts left the site English in production (Next fetched
  // it from itself and the language was lost), so the mapping lives here.
  const { beforeFiles } = await nextConfig.rewrites();
  const prefixed = LOCALES.filter((l) => l !== DEFAULT_LOCALE).join("|");
  const home = beforeFiles.find((r) => r.source === `/:locale(${prefixed})`);
  const pages = beforeFiles.find((r) => r.source === `/:locale(${prefixed})/:path*`);
  assert.equal(home?.destination, "/", `no rewrite for /:locale(${prefixed})`);
  assert.equal(pages?.destination, "/:path*", `no rewrite for /:locale(${prefixed})/:path*`);
});

test("the proxy never rewrites, it only sets the language", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "src", "proxy.ts"), "utf8");
  assert.doesNotMatch(src, /NextResponse\.rewrite\(/);
  assert.match(src, /headers\.set\("x-locale"/);
});

test("every platform page has a name in every language", () => {
  for (const [lang, m] of Object.entries(LANGUAGES)) {
    for (const t of TOOL_PAGES) assert.ok(m.toolNames[t.slug], `${lang} has no name for ${t.slug}`);
  }
});
