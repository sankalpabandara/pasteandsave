// What a search engine can find by following links, and what the sitemap tells
// it about each page. Both were wrong once: the translated pages were only
// reachable through a menu that draws its links when opened, and every sitemap
// date moved to the time of the latest deploy.
//
// Run: node --test test/crawl-links.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const read = (p) => fs.readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

test("the footer carries a link to every language, drawn from the start", () => {
  const links = read("src/components/LanguageLinks.tsx");
  // No state and no condition decides whether the links exist.
  assert.doesNotMatch(links, /useState|open\s*&&/);
  assert.match(links, /<a\b[^>]*\bhref=\{o\.href\}/);
  // The current language is a label; every other one is a link.
  assert.match(links, /o\.locale === current/);
  // Same cookie as the header menu, so the server does not undo the choice.
  assert.match(links, /document\.cookie = `lang=\$\{o\.locale\}/);
});

test("the footer builds those links for every language from the page's own address", () => {
  const footer = read("src/components/Footer.tsx");
  assert.match(footer, /LOCALES\.map\(\(l\) => \(\{ locale: l, name: LOCALE_NAMES\[l\], href: localeHref\(l, path\) \}\)\)/);
  assert.match(footer, /<LanguageLinks\b/);
  assert.match(footer, /path = "\/"/);
});

test("pages that have a translation pass their address to the footer", () => {
  assert.match(read("src/components/ToolLanding.tsx"), /<Footer path=\{path\} \/>/);
  assert.match(read("src/components/StickerPage.tsx"), /<Footer path=\{c\.path\} \/>/);
  assert.match(read("src/app/page.tsx"), /<Footer path="\/" \/>/);
});

test("the header menu keeps working as before", () => {
  const menu = read("src/components/LanguageMenu.tsx");
  assert.match(menu, /\{open && \(/);
  assert.match(menu, /document\.cookie = `lang=\$\{o\.locale\}/);
});

test("no sitemap date is the time of the build", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.doesNotMatch(sitemap, /new Date\(\)/, "a date taken from the clock moves on every deploy");
  assert.doesNotMatch(sitemap, /lastModified\s*=\s*now/);
  // Every entry states its own date.
  assert.match(sitemap, /lastModified: Date;/);
  assert.doesNotMatch(sitemap, /lastModified\?:/);
});

test("the fixed sitemap dates are real, in the past and not all the same", () => {
  const sitemap = read("src/app/sitemap.ts");
  const dates = [...sitemap.matchAll(/new Date\("(\d{4}-\d{2}-\d{2})T00:00:00Z"\)/g)].map((m) => m[1]);
  assert.ok(dates.length >= 6, `found ${dates.length} dates`);
  const today = new Date().toISOString().slice(0, 10);
  for (const d of dates) {
    assert.ok(!Number.isNaN(Date.parse(d)), d);
    assert.ok(d <= today, `${d} is in the future`);
  }
  assert.ok(new Set(dates).size >= 4, "the dates should differ between kinds of page");
});
