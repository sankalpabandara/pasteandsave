# PasteAndSave browser extension

Spots downloadable video and audio on any page while you browse, like a
download manager. A badge on the toolbar icon shows how many files were
found. Plain files save directly through the browser. Streams and protected
players are handed to pasteandsave.com, which fetches them whole.

Works in Chrome, Edge, Brave, Opera (Chromium) and Firefox from one codebase.

## What it does

- **Download without leaving the page.** A "Download now" button sits on the
  corner of any real video. Press it and the quality list opens there, with
  video qualities, their sizes and MP3, and picking one saves straight to the
  downloads folder. No new tab. A plain video file is saved by the browser
  directly. Decorative background loops, tiny clips and hidden players are
  ignored, only the largest of any stacked players is offered, and the ✕
  hides the button on that video for as long as the page is open.
- **One button on any video page.** Press the extension on a YouTube, TikTok,
  Instagram, Facebook or similar page and it hands the video on screen to
  PasteAndSave, which resolves the real download, YouTube included. On a feed
  it sends the clip you are looking at, not the feed.
- **Save every video found**, in one action, when a page has several.
- **Switch it off per site.** A toggle in the popup stops both the in-page
  button and the traffic watching for that site, subdomains included.
- Watches the page's own network traffic for video and audio, leaving out
  the small pieces a streaming player fetches
- Toolbar badge counts what it found
- One-click direct download for plain MP4, WebM, MP3 and similar files
- Streams (HLS/DASH, YouTube, Instagram, TikTok and other protected hosts)
  open on PasteAndSave with the link already loaded
- Right-click any page, link, video or audio to send it to PasteAndSave
- Filter the list by video, audio or streams; Save all downloads every
  plain file at once
- Per-item copy-link button, and a note button that fetches just the
  audio of a video as MP3 through the site
- Alt+Shift+S sends the current page to PasteAndSave from anywhere
- Adjustable minimum file size (50 KB / 200 KB / 1 MB) keeps tiny clips
  out of the list; the choice syncs across your browsers

## Tests

`node test/background.test.mjs` runs the worker against synthetic network
traffic: detection, classification, sizes from range responses, per-tab
isolation, navigation clearing, the item cap, settings, shortcut and menu
handling. Set `API_STYLE=firefox` to exercise the Firefox `browser` global.
`node --test test/background-races.test.mjs` loads the worker with storage
that answers late, the way a real browser does after the worker sleeps, and
covers settings, restores, stream pieces, who may send what, and downloads.
`test/popup-harness.html` runs the real popup against fixture data in a
plain browser tab.

## Install in Chrome / Edge / Brave

1. Download and unzip the extension folder
2. Open `chrome://extensions` (or `edge://extensions`)
3. Turn on "Developer mode" (top right)
4. Click "Load unpacked" and pick the unzipped folder

## Install in Firefox

Needs Firefox 140 or newer.

1. In the unzipped folder, delete `manifest.json` and rename
   `manifest-firefox.json` to `manifest.json` (Firefox runs the worker as
   an event page instead of a service worker)
2. Open `about:debugging#/runtime/this-firefox`
3. Click "Load Temporary Add-on"
4. Pick the `manifest.json` file
5. If the button never appears, open `about:addons`, choose PasteAndSave,
   then Permissions, and allow access to all websites

Firefox removes temporary add-ons when it closes. For a permanent install
the extension needs to be signed through addons.mozilla.org. It declares
that it sends the address of the page you choose to PasteAndSave, which
Firefox shows you when it is installed.

## Settings

Right-click the toolbar icon and choose Options (or open the extension's
details page and click Extension options):

- **Site address**: where streams and page links open. Defaults to
  https://pasteandsave.com. Until that domain is live, or if you run your
  own copy, set it to your server, for example `http://localhost:3030`.
- **Minimum file size**: files smaller than this never show in the list.

## Store copies

`node extension/build-store.mjs` writes the web store packages to `store/`.
Both copies are the same extension as the one on pasteandsave.com, YouTube
included; they differ only in which manifest sits at the top. The Chrome Web
Store does not welcome extensions that save YouTube videos, so the listing
text (the manifest name and description) never names YouTube, and a test
guards that. The capability is there, it just is not advertised; the owner
has chosen to carry the takedown risk. Listing text, store images and the
answers to each store's forms are in `docs/extension-store-listing.md`;
`node scripts/store-images.mjs` draws the images.

## Permissions it asks for and why

- `webRequest` + host access: to see media the page loads (read only)
- `downloads`: to save files with their proper names
- `contextMenus`: the right-click entries
- `activeTab`: to read the current tab's address when you open the popup
- `storage`: keeps the found-media list alive between browser events

The in-page button runs from a content script on http and https pages. It
reads video elements and the links around them to know where to draw itself
and which video it belongs to, and adds one element of its own to hold the
button. Nothing in the page's own markup is changed. The button lives in a
closed shadow root that resets inherited styles, and it only responds to
real clicks, so a page cannot press it on your behalf.
