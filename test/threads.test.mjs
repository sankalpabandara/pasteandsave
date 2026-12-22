// Threads posts read from their embed page (src/lib/threads.ts).
//
// Run: node --test test/threads.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseThreadsEmbed, threadsInfo, threadsPost } from "../src/lib/threads.ts";

test("post addresses, and nothing else", () => {
  assert.deepEqual(threadsPost("https://www.threads.com/@espn/post/DhObEXBH4Ng"), { user: "espn", code: "DhObEXBH4Ng" });
  assert.deepEqual(threadsPost("https://threads.net/@some.user_1/post/DhOaUo-jBF7/?xmt=AQF0"), {
    user: "some.user_1",
    code: "DhOaUo-jBF7",
  });
  assert.deepEqual(threadsPost("https://www.threads.com/@espn/post/DhJNc3lEwNY/media"), { user: "espn", code: "DhJNc3lEwNY" });
  for (const u of [
    "https://www.threads.com/@espn",
    "https://www.threads.com/@espn/media",
    "https://threads.com.evil.example/@espn/post/DhObEXBH4Ng",
    "ftp://www.threads.com/@espn/post/DhObEXBH4Ng",
    "not a url",
  ]) {
    assert.equal(threadsPost(u), null, u);
  }
});

// The shape of the embed page as served on 2026-12-22, cut down.
const CDN = "https://scontent-fra5-1.cdninstagram.com/o1/v/t16/f2/m84/AQN.mp4?_nc_cat=105&amp;_nc_sid=1d576d&amp;oe=6A00";
const EMBED = `<html><head><style>.SoloMediaContainer{display:block}</style></head>
<body class="x1 Locale_en_US"><a href="/@espn">espn</a>
<span class="TextContentContainerFull TextContentContainer"><span class="BodyTextContainer">Who would you play this with? &#x1f602; (via <a href="/@naiza.mma">&#064;naiza.mma</a>)</span></span>
<div class="SoloMediaContainer"><div class="SingleInnerMediaContainerVideo SingleInnerMediaContainer">
<video controls="1" loop="1" class=""><source src="${CDN}" /></video>
<div class="VideoPlayOverlay"><div class="VideoPlayButton"></div></div></div></div>
<span>1:16 PM · Dec 21, 2026</span><script>var x = "<video><source src=\"https://evil.example/a.mp4\"></video>";</script></body></html>`;

test("the video and the post text come out of the embed page", () => {
  const got = parseThreadsEmbed(EMBED);
  assert.deepEqual(got.videos, [CDN.replace(/&amp;/g, "&")]);
  assert.equal(got.text, "Who would you play this with? 😂 (via @naiza.mma )");
});

test("only Meta's own CDN files are kept, each once", () => {
  const html = `<video><source src="https://evil.example/x.mp4"></video>
<video><source src="http://scontent.cdninstagram.com/plain.mp4"></video>
<video><source src="https://video.xx.fbcdn.net/v/a.mp4"></video>
<video><source src="https://video.xx.fbcdn.net/v/a.mp4"></video>`;
  assert.deepEqual(parseThreadsEmbed(html).videos, ["https://video.xx.fbcdn.net/v/a.mp4"]);
  assert.deepEqual(parseThreadsEmbed("<html><img src=x></html>"), { videos: [], text: "" });
});

test("the answer is in yt-dlp's own shape", () => {
  const post = { user: "espn", code: "DhObEXBH4Ng" };
  const one = threadsInfo(post, { videos: ["https://video.fbcdn.net/a.mp4"], text: "" });
  assert.equal(one.title, "Threads video by @espn");
  assert.equal(one.extractor_key, "Threads");
  assert.equal(one.webpage_url, "https://www.threads.com/@espn/post/DhObEXBH4Ng");
  assert.deepEqual(one.formats, [{ format_id: "video-1", url: "https://video.fbcdn.net/a.mp4", ext: "mp4", protocol: "https" }]);
  const two = threadsInfo(post, { videos: ["https://video.fbcdn.net/a.mp4", "https://video.fbcdn.net/b.mp4"], text: "x".repeat(300) });
  assert.equal(two.title.length, 120);
  assert.deepEqual(two.formats.map((f) => f.format_note), ["Video 1", "Video 2"]);
});
