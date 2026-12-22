// Bing video links turned back into the video's own address
// (src/lib/bing-video.ts).
//
// Run: node --test test/bing-video.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { bingClickTarget, bingDetailsTarget, bingPageKeys, bingVideoRef, findBingVideo } from "../src/lib/bing-video.ts";

const MID = "2FADBA00DB12B25002AF2FADBA00DB12B25002AF";

test("a result click carries its target", () => {
  assert.equal(
    bingClickTarget("https://www.bing.com/ck/a?!&&p=abc&ptn=3&ver=2&u=a1aHR0cHM6Ly93d3cueW91dHViZS5jb20vd2F0Y2g_dj1JNEVlTk1YcGFZOA&ntb=1"),
    "https://www.youtube.com/watch?v=I4EeNMXpaY8",
  );
  // Not Bing, or leading back to Bing, or not a web address: nothing.
  assert.equal(bingClickTarget("https://example.com/ck/a?u=a1aHR0cHM6Ly93d3cueW91dHViZS5jb20vd2F0Y2g_dj1JNEVlTk1YcGFZOA"), null);
  assert.equal(
    bingClickTarget("https://www.bing.com/ck/a?u=a1" + Buffer.from("https://www.bing.com/search?q=x").toString("base64url")),
    null,
  );
  assert.equal(bingClickTarget("https://www.bing.com/ck/a?u=a1" + Buffer.from("javascript:alert(1)").toString("base64url")), null);
  assert.equal(bingClickTarget("https://www.bing.com/ck/a?u=zz"), null);
});

test("Bing's video player addresses give their search and video id", () => {
  assert.deepEqual(
    bingVideoRef(`https://www.bing.com/videos/riverview/relatedvideo?q=cat+video&&mid=${MID}&churl=https%3a%2f%2fwww.youtube.com%2fchannel%2fUC&FORM=VRDGAR`),
    { q: "cat video", mid: MID },
  );
  assert.deepEqual(bingVideoRef(`https://www.bing.com/videos/search?q=cat+video&view=detail&mid=${MID}&FORM=VIRE`), {
    q: "cat video",
    mid: MID,
  });
  // No search words is still a video; the id is read whatever its case.
  assert.deepEqual(bingVideoRef(`https://www.bing.com/videos/search?view=detail&mid=${MID.toLowerCase()}`), { q: "", mid: MID });
  assert.equal(bingVideoRef("https://www.bing.com/videos/search?q=cat+video"), null);
  assert.equal(bingVideoRef(`https://www.bing.com/images/search?q=cat&mid=${MID}`), null);
  assert.equal(bingVideoRef("https://www.bing.com/videos/search?q=a&mid=../../admin"), null);
  assert.equal(bingVideoRef(`https://www.bing.com.evil.example/videos/search?q=a&mid=${MID}`), null);
});

// One result as Bing's page carried it on 2026-12-22, cut down.
const ROW = `<div class="mc_vtvc" vrhm="{&quot;cid&quot;:&quot;vrptalgo&quot;,&quot;murl&quot;:&quot;https://www.youtube.com/watch?v=I4EeNMXpaY8&quot;,&quot;mid&quot;:&quot;${MID}&quot;,&quot;vt&quot;:&quot;Jurassic George&#39;s Dino Adventures!&quot;,&quot;pgurl&quot;:&quot;https://www.youtube.com/watch?v=I4EeNMXpaY8&quot;,&quot;capt&quot;:{&quot;maxac&quot;:0}}"></div>`;
const OTHER = `<div vrhm="{&quot;mid&quot;:&quot;AAAA00DB12B25002AF2FADBA00DB12B25002AF&quot;,&quot;pgurl&quot;:&quot;https://www.dailymotion.com/video/x1&quot;}"></div>`;

test("the video is found among the results by its id", () => {
  assert.equal(findBingVideo(OTHER + ROW, MID), "https://www.youtube.com/watch?v=I4EeNMXpaY8");
  assert.equal(findBingVideo(OTHER + ROW, MID.toLowerCase()), "https://www.youtube.com/watch?v=I4EeNMXpaY8");
  assert.equal(findBingVideo(OTHER, MID), null);
  // Without a page address, the media address; never Bing itself.
  const murlOnly = ROW.replace(/,&quot;pgurl&quot;:&quot;[^&]*&quot;/, "");
  assert.equal(findBingVideo(murlOnly, MID), "https://www.youtube.com/watch?v=I4EeNMXpaY8");
  const toBing = ROW.replace(/https:\/\/www\.youtube\.com\/watch\?v=I4EeNMXpaY8/g, "https://www.bing.com/videos/x");
  assert.equal(findBingVideo(toBing, MID), null);
});

test("the player page's two values for its details request", () => {
  // As they sat in the page on 2026-12-22, cut down.
  const page = `<script>_G={Region:"WW",IG:"D0A6F3B4999047DD94862B909D84E8D4",EF:{}};</script>
<div id="b_data" data-pageconfig="{&quot;persistedQueryStrings&quot;:&quot;skey=5GcbXtyPNQn8GqbXwJGkp5jXqDRf1Cpx7dZnn0CWosw&amp;safeSearch=Moderate&amp;mkt=en-ww&quot;}"></div>`;
  assert.deepEqual(bingPageKeys(page), { ig: "D0A6F3B4999047DD94862B909D84E8D4", skey: "5GcbXtyPNQn8GqbXwJGkp5jXqDRf1Cpx7dZnn0CWosw" });
  assert.equal(bingPageKeys(page.replace(/IG:"[^"]*"/, "")), null);
  assert.equal(bingPageKeys(page.replace(/skey=[^&]*/, "")), null);
});

test("the details answer gives the video's page, for this video only", () => {
  const answer = JSON.stringify({
    _type: "Videos/VideoDetails",
    videoResult: {
      webSearchUrl: `https://www.bing.com/videos/search?q=cat%20video&view=detail&mid=${MID}`,
      contentUrl: "https://www.youtube.com/watch?v=I4EeNMXpaY8",
      hostPageUrl: "https://www.youtube.com/watch?v=I4EeNMXpaY8",
    },
  });
  assert.equal(bingDetailsTarget(answer, MID), "https://www.youtube.com/watch?v=I4EeNMXpaY8");
  assert.equal(bingDetailsTarget(answer, "AAAA00DB12B25002AF2FADBA00DB12B25002AF"), null);
  // Listed under videoByIdResults alone, or with only contentUrl.
  const byId = JSON.stringify({ videoByIdResults: { value: [{ contentUrl: "https://vimeo.com/76979871" }] } });
  assert.equal(bingDetailsTarget(byId, MID), "https://vimeo.com/76979871");
  // Back to Bing, not a web address, or not JSON at all: nothing.
  assert.equal(bingDetailsTarget(JSON.stringify({ videoResult: { hostPageUrl: "https://www.bing.com/videos/x" } }), MID), null);
  assert.equal(bingDetailsTarget(JSON.stringify({ videoResult: { hostPageUrl: "file:///etc/passwd" } }), MID), null);
  assert.equal(bingDetailsTarget("<!DOCTYPE html><title>Search</title>", MID), null);
});
