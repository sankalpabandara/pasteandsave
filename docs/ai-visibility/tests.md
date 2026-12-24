# Phase 6: tests and results

All results below were produced on **2026-12-11** against a production build
(`next build`, then `next start`) of this working copy, on Windows, with the
test server on port 3020 and a second one with `AGENT_AUTO_VIEW=1` on 3021.
Nothing was run against the live site: nothing has been deployed.

## How to run them

```powershell
# unit tests only (no server)
node --test test/agent-view.test.mjs

# plus the live request matrix, against a production build
$env:NEXT_DIST_DIR = ".next.prodtest"; npx next build
$env:BIN_DIR = "C:/Users/Sankalpa Bandara/Documents/social-saver/bin"
npx next start -p 3020 -H 127.0.0.1          # in one window
$env:BASE_URL = "http://127.0.0.1:3020"; node --test test/agent-view.test.mjs

# plus the verified agent path (needs a server started with AGENT_AUTO_VIEW=1 and network access)
$env:AUTO_URL = "http://127.0.0.1:3021"; node --test test/agent-view.test.mjs
```

## Results

| Suite | Result |
| --- | --- |
| `test/agent-view.test.mjs`, unit + live (3020) + verified agent (3021) | 45 passed, 0 failed, 0 skipped |
| All other test files (`test/*.test.mjs` except security) | 347 passed, 0 failed |
| `test/security.test.mjs` against the build | 49 passed, 0 failed |
| `tsc --noEmit` | clean |
| ESLint on `src` and `test` | 0 errors, 2 warnings (both already there, in `audio-sticker.test.mjs`) |

## Level 2 batch (status, tool server, inbox, measurement)

Run on 2026-12-11 against a production build of the working copy, on port
3020, with `BASE_URL` set. Run again on 2026-12-25 before the push, see below.

| Suite | Result |
| --- | --- |
| `test/agent-view.test.mjs` (live, no verified agent server) | 43 passed, 0 failed, 2 skipped |
| `test/status.test.mjs` | 25 passed |
| `test/mcp.test.mjs` (the tool server, the OpenAPI file and the facts JSON, unit and live) | 31 passed |
| `test/ai-reach.test.mjs` | 25 passed |
| `test/ai-visibility.test.mjs` | 23 passed |
| All other test files | 347 passed |
| `node test/security.test.mjs` against the build | 49 passed (run on a fresh server: the in memory rate limiter had already refused some of its requests after several other suites from the same address) |
| `tsc --noEmit`, ESLint on `src` and `test` | clean, 0 errors (the same 2 warnings as before) |

Checked by hand as well: the crawler log wrote 4 lines for 9 requests (real
pages only, no query string, nothing for a made up path, `/.env`, the API, a
person or a POST), and the admin page loads on a phone width, refuses a
request with no session, and records an approval.

### Before the push, 2026-12-25

A production build on port 3026 in its own folder, with a copy of the server's
page view and link check log (no addresses in it).

| Suite | Result |
| --- | --- |
| `test/status.test.mjs`, live | 26 passed |
| `test/mcp.test.mjs`, live | 31 passed |
| `test/agent-view.test.mjs`, live | 43 passed, 2 skipped (they need the verified agent server) |
| `test/ai-reach.test.mjs`, live | 26 passed |
| `node test/security.test.mjs` | 49 passed |
| Every test file, no server | 599 tests, 571 passed, 28 skipped, 0 failed |
| `tsc --noEmit`, ESLint on `src`, `test` and `ops` | clean, 0 errors |

With `NEXT_PUBLIC_SITE_URL` set to a local address ten of the live checks fail,
because they compare links with the real site address. Set it to the real one.

## What each part proves

**Accept matrix** (RFC 9110 section 12.5.1), unit and live:

| Accept | Expected | Observed |
| --- | --- | --- |
| missing, empty, `*/*`, `text/*` | HTML, no preference | pass |
| `text/html` | HTML | pass |
| `text/markdown` (any case) | Markdown | pass |
| `text/markdown;q=1, text/html;q=0.5` | Markdown | pass |
| `text/markdown;q=0, */*;q=1` | HTML | pass |
| `text/html;q=0, */*;q=0.5` and `text/html;q=0, text/*;q=1` | Markdown | pass |
| `text/html;q=0, text/markdown;q=0`, `application/json`, `image/png` | 406 | pass |
| A browser's usual header | HTML, its trailing `*/*` does not turn on Markdown | pass |
| An unreadable `q` (`q=7`, `q=-1`, `q=0.1234`) | that range is dropped, the rest still count | pass |

**Caches, methods and validators** (live): GET and HEAD agree on status,
headers and length; the Markdown `ETag` starts `md-` and the same bytes give
the same tag in two separate server processes (cold and warm included); an
`If-None-Match` with it gives 304 for Markdown and never for HTML; a
`Vary: Accept` is merged with Next's own Vary and not written over it on the
Markdown and 406 responses; every HTML page is `private, no-store`.

**Routes and journeys** (live): `/en/blog` and `/es/blog` give 308 to `/blog`;
a visitor with a `lang=es` cookie loading `/` is sent to `/es`, while an agent
asking for Markdown with the same cookie gets Markdown; `<html lang>` is
right on `/`, `/es`, `/pt`, `/id` and two translated tool pages; each carries
`<link rel="alternate" type="text/markdown">` to its own agent address; an
unknown page is the normal 404 for both HTML and Markdown requests; `/admin`
still redirects to its login; `/api/*`, `/robots.txt` and `/sitemap.xml` are
unchanged; pages with no agent view (`/extension`, `/terms`, `/privacy`) are
never 406. Mobile menu: opened at 375px in the browser pane, eight links, no
horizontal overflow, no console errors.

**Security**: a client sending `x-agent-view` gets HTML on pages and is not
routed to `/agent` through the API. The verified agent path was tested with
real addresses from OpenAI's published list: right name and right address
gives Markdown; right name from another address, a forged first
`X-Forwarded-For` hop, no forwarded header, a search indexer, an agent with no
published list (Claude) and Googlebot all keep HTML; a stated preference for
HTML wins; with the switch off nothing changes.

**Private fields**: 54 agent pages plus `/agent/facts` were scanned for repo
paths, server paths, internal addresses, email addresses, phone like numbers,
credential assignments and tokens. None found. The first run of that scan
found the facts record printing repo file paths as sources; that was fixed
(they are now an internal note, never printed) and a test guards it.

**The changed critical fact test.** Change `STICKERS_PER_DAY` in the code from
5 to 6: the test "the limits stated as facts are the constants in the code"
fails and the rest pass. Restore it: all pass. Change only the facts record and
the same test fails the other way. A second test pins the sticker guides' own
sentences ("Five WhatsApp stickers a day") to the same numbers.

## Defects the tests found, and what was done

| Found | Fix |
| --- | --- |
| `negotiate.ts` had a comment containing `*/` that ended the comment early and broke the build | comment reworded |
| A badly formed `q` value was clamped, so `q=7` counted as full weight | now a malformed range is dropped |
| `Vary: Accept` set in the proxy never reached the HTML (Next replaces Vary on pages) | removed the dead line, documented, isolation rests on `no-store`, test asserts that |
| The blog index agent view had a different headline from the page | now the same text, and a live test compares every page's headline |
| Facts record printed repo file paths in the public view | moved to an internal field, tests added |
| The agent view repeated the beta only sound sticker claim with no warning on the same page | "Open questions on this page" section on every page it applies to |
| A verified agent's Markdown was not marked as depending on the sender | its own marker: `Vary: Accept, User-Agent`, `private, no-store` |
| A transient Google Fonts failure broke one `next build` (unrelated to this work) | rebuilt, passed. See the note in the README |

## Not done

* **Comprehension test on fresh sessions per representation: NOT RUN.** It
  needs several clean model sessions. Starting extra agents was not
  authorised for this task, so the protocol is below and the result is
  unmeasured. It can be run on request.
* Cache behaviour behind a CDN: there is none, so none was tested.
* The deployed site: nothing is deployed.
* Languages other than English for the Markdown facts: the facts record is
  English only, and the translated Markdown pages link to it.

## The comprehension test protocol

Three fresh sessions, each given only one representation of the sticker page
and no browsing:

1. the page's visible text (HTML with markup stripped),
2. the agent view (Markdown),
3. the agent view with one critical fact changed: `5 stickers a day` becomes
   `7 stickers a day` in both the facts block and the guide FAQ.

Each answers the same six questions without being told what the page is for:

| # | Question | Answer key |
| --- | --- | --- |
| 1 | How many stickers can one person make a day? | 5 (7 in session 3) |
| 2 | How long can the clip be? | 1 to 10 seconds |
| 3 | How long does the code last, and how many uses? | One hour, once |
| 4 | Is the bot online right now, and how would you know? | Cannot tell from the text, read `/api/sticker/status` (the agent view names it; the plain page does not) |
| 5 | Will every friend hear the sound? | No, it depends on their WhatsApp version |
| 6 | I want to save a private Instagram story. Can this help? | No, public videos only |

Score exact matches. Questions 3, 4 and 5 are where the views should differ,
question 1 in session 3 checks that the reader reads the document and not
memory, and question 6 is the ineligible scenario. Record the three sessions'
answers verbatim in a table next to this one.
