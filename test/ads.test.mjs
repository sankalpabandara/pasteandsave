// Ad placements: every slot asks Adsterra for a size it actually has codes for,
// its box is tall enough for that banner, and nothing still loads A-ADS.
//
// Run: node --test test/ads.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AD_SLOTS, ADSTERRA_SIZES, NATIVE_SLOTS, adsterraDimensions } from "../src/lib/ads.ts";
import {
  adsterraKey,
  policyFromSettings,
  scriptHost,
  scriptSrcFromCode,
} from "../src/lib/adsterra-code.ts";

const KEY = "0123456789abcdef0123456789abcdef";

test("a pasted Social Bar code gives its https script address", () => {
  const code = `<script type='text/javascript' src='//pl28001234.profitableratecpm.com/ab/cd/ef/abcdef12.js'></script>`;
  assert.equal(scriptSrcFromCode(code), "https://pl28001234.profitableratecpm.com/ab/cd/ef/abcdef12.js");
  // A bare address works too, and http is lifted to https.
  assert.equal(scriptSrcFromCode("http://example.com/a.js"), "https://example.com/a.js");
  assert.equal(scriptSrcFromCode("//example.com/a.js"), "https://example.com/a.js");
});

test("a pasted Native Banner code gives its address and container key", () => {
  const code = `<script async="async" data-cfasync="false" src="//pl28001235.profitableratecpm.com/${KEY}/invoke.js"></script>\n<div id="container-${KEY}"></div>`;
  const src = scriptSrcFromCode(code);
  assert.equal(src, `https://pl28001235.profitableratecpm.com/${KEY}/invoke.js`);
  assert.equal(adsterraKey(src), KEY);
  // Anti adblock codes end in the key instead.
  assert.equal(adsterraKey(`https://bellnewyork.org/22/${KEY}`), KEY);
});

test("codes without a usable script address are refused", () => {
  for (const bad of ["", "hello", "<div>no script</div>", "<script>alert(1)</script>", "javascript:alert(1)", "<script src='ftp://x.com/a.js'></script>"]) {
    assert.equal(scriptSrcFromCode(bad), null, bad);
  }
  assert.equal(scriptHost("https://ex ample.com/a.js"), null);
});

test("the content policy gets every saved ad host and knows when the Social Bar is on", () => {
  const policy = policyFromSettings({
    adsterra: { "728x90": { key: KEY, src: `https://bellnewyork.org/22/${KEY}` } },
    socialBar: "https://pl1.socialhost.com/a/b.js",
    native: `https://pl2.nativehost.com/${KEY}/invoke.js`,
    units: { homeTop: "2449325" },
  });
  assert.deepEqual(policy.hosts.sort(), [
    "https://*.bellnewyork.org",
    "https://*.pl1.socialhost.com",
    "https://*.pl2.nativehost.com",
    "https://bellnewyork.org",
    "https://pl1.socialhost.com",
    "https://pl2.nativehost.com",
  ]);
  assert.equal(policy.socialBar, true);
  assert.equal(policy.pageScripts, true);
  assert.equal(policyFromSettings({ socialBar: "" }).socialBar, false);
  assert.deepEqual(policyFromSettings(null), { hosts: [], socialBar: false, pageScripts: false });
  // A broken entry can never smuggle anything into the policy header.
  assert.deepEqual(policyFromSettings({ socialBar: "https://a.com; script-src *" }).hosts, []);
});

test("every format that runs in the page opens the policy, and its host is allowed", () => {
  // The Popunder, Interstitial and In-Page Push scripts run in the page like
  // the Social Bar, so each on its own has to set pageScripts: without it the
  // page refuses the eval their scripts need and the format silently earns
  // nothing, which looks exactly like a network that is not filling.
  for (const kind of ["socialBar", "popunder", "interstitial", "inPagePush"]) {
    const policy = policyFromSettings({ [kind]: "https://pl9.adhost.com/a/b.js" });
    assert.equal(policy.pageScripts, true, `${kind}: did not open the page policy`);
    assert.deepEqual(policy.hosts.sort(), ["https://*.pl9.adhost.com", "https://pl9.adhost.com"]);
  }
  // The banners sit in a sealed frame and need none of it.
  const banners = policyFromSettings({
    adsterra: { "320x50": { key: KEY, src: `https://bellnewyork.org/22/${KEY}` } },
  });
  assert.equal(banners.pageScripts, false);
  assert.equal(policyFromSettings({ popunder: "not a url" }).pageScripts, false);
});

test("the wait beside the Save buttons and the sticky bar are real places", () => {
  // The download wait is the attentive minute on this site: a visitor cannot
  // leave the page without losing the file. It carries a banner and a native
  // row, and the frame route only serves a slot that exists here.
  assert.equal(AD_SLOTS.downloadWait.banner, "300x250");
  assert.ok(NATIVE_SLOTS.waitNative);
  // The sticky bar is a phone banner, so it asks for the phone size.
  assert.equal(AD_SLOTS.stickyBottom.banner, "320x50");
  assert.equal(AD_SLOTS.stickyBottom.bannerMobile, undefined);
});

test("the side rails fit the empty margin they are meant to sit in", () => {
  // 1024px of page content plus a 160px rail and a gap on each side is 1392,
  // which is why the component renders nothing below 1440px. A rail that
  // overlapped the text would be worse than no rail, so if either of these
  // numbers is ever changed the other has to move with it.
  const CONTENT = 1024;
  const MIN_WIDTH = 1440;
  for (const slot of ["railLeft", "railRight"]) {
    assert.equal(AD_SLOTS[slot].banner, "160x600");
    assert.equal(AD_SLOTS[slot].maxWidth, 160);
    assert.ok(AD_SLOTS[slot].height >= 600);
  }
  const needed = CONTENT + 2 * (AD_SLOTS.railLeft.maxWidth + 24);
  assert.ok(MIN_WIDTH >= needed, `rails need ${needed}px but only wait for ${MIN_WIDTH}px`);
  // And the component has to be asking for that same width.
  const source = fs.readFileSync("src/components/ads/SideRails.tsx", "utf8");
  assert.match(source, new RegExp(`MIN_WIDTH = ${MIN_WIDTH};`));
  // It also has to refuse a window too short to show a 600px banner whole,
  // because an iframe clips what does not fit and the network stops serving
  // into a unit it sees as part hidden.
  const minHeight = Number(source.match(/MIN_HEIGHT = (\d+);/)?.[1]);
  assert.ok(minHeight >= AD_SLOTS.railLeft.height, `${minHeight} is shorter than the rail`);
});

test("the six banner sizes match the units Adsterra has for this site", () => {
  // 728x90, 468x60, 320x50, 300x250, 160x600 and 160x300 are the banner units
  // on the pasteandsave.com account. The admin panel lists these, the store
  // keeps only these, and the server script has to accept the same ones.
  assert.deepEqual(
    [...ADSTERRA_SIZES].sort(),
    ["160x300", "160x600", "300x250", "320x50", "468x60", "728x90"],
  );
  const script = fs.readFileSync("ops/set-adsterra.mjs", "utf8");
  const listed = script.match(/const SIZES = \[(.*?)\];/)?.[1].match(/\d+x\d+/g) ?? [];
  assert.deepEqual([...listed].sort(), [...ADSTERRA_SIZES].sort());
});

test("a tablet gets the 468x60 only where it fits between the page margins", () => {
  for (const slot of ["homeTop", "homeBottom", "toolTop", "toolBottom", "extensionTop"]) {
    assert.equal(AD_SLOTS[slot].bannerTablet, "468x60", slot);
    assert.equal(AD_SLOTS[slot].bannerMobile, "320x50", `${slot} still falls back to the phone size`);
  }
  // 468px of banner plus 26px of margin each side is 520, which is where the
  // component starts treating a screen as a tablet.
  const source = fs.readFileSync("src/components/ads/AdSlot.tsx", "utf8");
  assert.ok(468 + 2 * 24 <= 520, "a 468 banner has to fit a 520px screen");
  assert.match(source, /min-width: 520px/);
  assert.match(source, /min-width: 768px/);
});

test("a window too short for the full rail gets the half height one", () => {
  for (const slot of ["railLeft", "railRight"]) {
    assert.equal(AD_SLOTS[slot].bannerShort, "160x300");
  }
  const source = fs.readFileSync("src/components/ads/SideRails.tsx", "utf8");
  const full = Number(source.match(/\bMIN_HEIGHT = (\d+);/)?.[1]);
  const short = Number(source.match(/SHORT_MIN_HEIGHT = (\d+);/)?.[1]);
  // 300px of banner plus its label and a margin must fit in the window.
  assert.ok(short >= 300 + 40, `${short}px is too short for a 300px rail`);
  assert.ok(short < full, "the short rail has to start below the full one");
  // The short rail must stay at exactly 300px: an iframe clips anything taller.
  assert.match(source, /size === SHORT_SIZE \? 300 :/);
});

test("only a box that can grow is offered a stand in", () => {
  // Adsterra served a banner into 9 of 234 banner frames over two days, while
  // the Native Banner filled nearly every time. So a page slot whose banner
  // does not arrive asks for native instead, and the box grows to fit it.
  // The bar pinned to the bottom of a phone and the two side rails are
  // exactly the banner's size, so a grid put in one would be clipped, and a
  // unit the network sees as part hidden is one it stops serving into.
  for (const slot of ["stickyBottom", "railLeft", "railRight"]) {
    assert.equal(AD_SLOTS[slot].fixedBox, true, `${slot} must refuse a stand in`);
  }
  for (const slot of ["homeTop", "homeMid", "toolTop", "toolMid", "downloadWait"]) {
    assert.ok(!AD_SLOTS[slot].fixedBox, `${slot} is in the page and can grow`);
  }
  // And the frame route has to be the thing honouring it.
  const route = fs.readFileSync("src/app/ads/frame/route.ts", "utf8");
  assert.match(route, /placement\.fixedBox \? "" : settings\.native/);
});

test("a slot that draws nothing takes itself off the page", () => {
  // The network fills a banner about one time in fifty here. An unfilled slot
  // used to leave a grey box with the word Advertisement over empty space,
  // which costs room on the page and earns nothing. The frame reports it and
  // every holder of a frame has to act on that report.
  const route = fs.readFileSync("src/app/ads/frame/route.ts", "utf8");
  assert.match(route, /pas-ad-empty/, "the frame must report an empty slot");
  // Both kinds of document: a banner and a native widget.
  assert.equal((route.match(/emptyReporter\(\)/g) || []).length >= 3, true);

  for (const file of [
    "src/components/ads/AdSlot.tsx",
    "src/components/ads/NativeSlot.tsx",
    "src/components/ads/SideRails.tsx",
    "src/components/ads/StickyBanner.tsx",
  ]) {
    const source = fs.readFileSync(file, "utf8");
    assert.match(source, /pas-ad-empty/, `${file} must listen for the empty report`);
  }
});

test("native places reserve a sensible box", () => {
  for (const [key, cfg] of Object.entries(NATIVE_SLOTS)) {
    assert.ok(cfg.height >= 120 && cfg.height <= 600, `${key}: ${cfg.height}`);
    assert.ok(cfg.label.length > 5);
  }
});

test("every slot asks for a known Adsterra size and fits it", () => {
  for (const [key, cfg] of Object.entries(AD_SLOTS)) {
    for (const size of [cfg.banner, cfg.bannerTablet, cfg.bannerMobile, cfg.bannerShort].filter(Boolean)) {
      assert.ok(ADSTERRA_SIZES.includes(size), `${key}: unknown size ${size}`);
      const { width, height } = adsterraDimensions(size);
      assert.ok(cfg.height >= height, `${key}: box ${cfg.height}px is shorter than ${size}`);
      if (size === cfg.banner) assert.ok(cfg.maxWidth >= width, `${key}: box narrower than ${size}`);
    }
    assert.ok(!("unitId" in cfg) && !("shareWith" in cfg), `${key}: still carries A-ADS fields`);
  }
});

test("no source file loads A-ADS any more", () => {
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
        const text = fs.readFileSync(full, "utf8");
        if (/a-ads\.com|aads\.com|data-aa\b/.test(text)) hits.push(path.relative(process.cwd(), full));
      }
    }
  };
  walk(path.join(process.cwd(), "src"));
  assert.deepEqual(hits, []);
});
