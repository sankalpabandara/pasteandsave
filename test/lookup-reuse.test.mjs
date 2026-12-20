// Which sites' downloads replay the lookup's own links.
//
// Run: node --test test/lookup-reuse.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const src = fs.readFileSync(path.join(process.cwd(), "src", "lib", "jobs.ts"), "utf8");
const start = src.indexOf("function reusesLookup(");
assert.notEqual(start, -1, "reusesLookup not found in jobs.ts");
const open = src.indexOf("{", start);
let end = open;
for (let depth = 0, j = open; j < src.length; j++) {
  if (src[j] === "{") depth++;
  else if (src[j] === "}" && --depth === 0) {
    end = j;
    break;
  }
}
const reusesLookup = new Function("rawUrl", src.slice(open + 1, end));

test("Facebook and Instagram downloads reuse what the lookup read", () => {
  for (const u of [
    "https://www.facebook.com/watch/?v=1",
    "https://fb.watch/abc/",
    "https://www.instagram.com/reel/Chunk8-jurw/",
    "https://instagram.com/p/aye83DjauH/",
    "https://instagr.am/p/aye83DjauH/",
  ]) {
    assert.equal(reusesLookup(u), true, u);
  }
});

test("other sites read the page again, as before", () => {
  for (const u of [
    "https://www.tiktok.com/@a/video/1",
    "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    "https://notinstagram.com/p/1",
    "https://instagram.com.evil.example/p/1",
    "not a url",
  ]) {
    assert.equal(reusesLookup(u), false, u);
  }
});
