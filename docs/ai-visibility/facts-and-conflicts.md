# Phase 3: one facts source, its conflicts, and the priority page

Checked on **2026-12-11**. Owner: the site owner.

## The facts source

All verified facts live in [src/content/facts.ts](../../src/content/facts.ts).
Each entry has: an id, the claim, a public source, the pages it covers, the
date it was checked, and what should trigger a recheck. Code derived limits
also carry an internal note saying which constant they come from. That note is
never printed.

The agent view prints these facts on every page that needs them and in full at
`/agent/facts`. The human pages keep their own prose, so "one source" means
this, precisely:

* The **agent view** is built from `facts.ts`, plus the same guide and FAQ text
  the human page uses (it reads the same files).
* The **numbers** in `facts.ts`, in the guide prose and in the code are three
  separate copies. `test/agent-view.test.mjs` pins all three together. Change
  `STICKERS_PER_DAY` from 5 to 6 and the test fails and names the facts. This
  was run on 2026-12-11: the test failed, then passed again after the change
  was undone.
* What is **not** automatic: nothing rewrites page copy when a number changes.
  The test tells you where to edit. That is a deliberate choice, because page
  copy is the site's voice and is edited by a person.

| Fact id | Statement (short) | Source | Checked |
| --- | --- | --- | --- |
| service | Free site that saves public videos as MP4 or MP3 | home page | 2026-12-11 |
| device | Runs in a browser, nothing to install, extension optional | TikTok page, /extension | 2026-12-11 |
| languages | Home and YouTube, TikTok, Instagram, Facebook pages in en, es, pt, id | language links | 2026-12-11 |
| price | 0 USD, earns from ads, pages show ads | home page markup | 2026-12-11 |
| account | No account needed | home page FAQ | 2026-12-11 |
| public-only | Public videos only | TikTok page FAQ | 2026-12-11 |
| formats | MP4 best quality, MP3 or M4A from the Audio tab | home page | 2026-12-11 |
| permission | Save only what you own or may use | /terms | 2026-12-11 |
| rate | 12 requests a minute, 2 at once, playlist lists 25 | the service (not on a page) | 2026-12-11 |
| sites-count | 1,079 sites, engine yt-dlp 2026.11.23 | /supported-sites | 2026-12-11 |
| sticker-what | Video to animated sticker, delivered by a bot in a group | sticker pages | 2026-12-11 |
| sticker-sound-support | Sound plays only on WhatsApp versions that support it | WABetaInfo, sticker page | 2026-12-11 |
| sticker-length | 1 to 10 seconds | sticker page | 2026-12-11 |
| sticker-upload | 80 MB video, 8 MB audio, first 11 seconds used | sticker page | 2026-12-11 |
| sticker-daily | 5 stickers a day | sticker page FAQ | 2026-12-11 |
| sticker-code | Code works once, for one hour | sticker page | 2026-12-11 |
| sticker-privacy | Group members see numbers, ordinary number, may stop | sticker page | 2026-12-11 |

Live details are not stored as facts. The sticker bot's state is read from
`https://pasteandsave.com/api/sticker/status`, which returns
`{"ready": true}` or `{"ready": false}`. It is allowed in robots.txt. Today it
returns `false`.

## Conflicts found

Three are open. None is hidden: each is printed under "Open questions" on the
pages it touches and in full at `/agent/facts`, and none is repeated as fact.

| Id | The claim | What was found | What settles it |
| --- | --- | --- | --- |
| no-limits-wording | Several downloader pages say the tool has no limits | The service limits a visitor to 12 requests a minute, 2 at once, 25 playlist videos. No daily cap was found in the code reviewed | The owner confirms the intended wording. Draft 1 in [answers-and-review.md](answers-and-review.md) is ready |
| sticker-delivery | A bot in a WhatsApp group sends the sticker | The bot was logged out on 6 December 2026 and is offline | Relink the bot with the owner at the spare phone. Agents read the live status link in the meantime |
| sound-sticker-rollout | The sticker pages say sound stickers are in the Android beta only (25 November 2026) | WABetaInfo reported on 29 November 2026 that WhatsApp is rolling sound stickers out on Android and iOS, in stages | The owner rewrites the section after reading WhatsApp's own release notes. Draft 2 is ready |

Also noted, not a conflict: the live pages' JSON LD marks the price as 0 USD
while the pages show ads. Both are stated in the `price` fact together.

## The priority page: the WhatsApp audio sticker maker

Chosen because it carries the most facts an assistant has to get right (limits,
codes, a live service that can be offline), and because it is the page whose
copy is most likely to go stale.

| Part | Where it is |
| --- | --- |
| Canonical URL | `https://pasteandsave.com/whatsapp-audio-sticker-maker` |
| Human answer | The tool and its guide on the page itself, unchanged |
| Agent facts | `https://pasteandsave.com/agent/whatsapp-audio-sticker-maker`, or the same URL with `Accept: text/markdown` |
| Source links | Under "Sources" in the agent view, and per fact under "Facts and limits" |
| Action link | "Next step": open the page, choose a video or paste a link, check the live status first |
| Live availability link | `https://pasteandsave.com/api/sticker/status` |

### Before and after

Measured on the finished production build on 2026-12-11:

| | Human page (HTML) | Agent view (Markdown) |
| --- | --- | --- |
| Size | 129,465 bytes | 15,106 bytes |
| Compressed (gzip) | 25,340 bytes | 5,205 bytes |
| Readable words | 2,258 | 2,710 |
| Live status link | no | yes |
| Verified date on the page | no | yes (2026-12-11) |
| Per fact source and recheck trigger | no | yes |
| Open conflicts listed | no | yes |
| Says which URL to cite | no | yes ("Agent view of <canonical>. Cite and link to that page.") |

The Markdown is about 8.6 times smaller in bytes, not shorter in words: it
carries more of the things an assistant needs to check, in less markup. The
same measurement for six other pages:

| Page | HTML bytes | Markdown bytes | Ratio |
| --- | --- | --- | --- |
| `/` | 99,398 | 14,551 | 6.8x |
| `/tiktok-video-downloader` | 85,926 | 5,408 | 15.9x |
| `/whatsapp-voice-sticker-maker` | 109,186 | 10,364 | 10.5x |
| `/blog/video-quality-explained` | 98,886 | 6,363 | 15.5x |
| `/supported-sites` | 126,586 | 13,589 | 9.3x |
| `/blog` | 107,102 | 5,758 | 18.6x |

The existing HTML was already server rendered and readable without
JavaScript (checked on the raw HTML of each main page type on 2026-12-11), so the
agent view adds precision and a stable shape. It does not rescue pages that
were unreadable.

### A real excerpt

The first lines of the agent view, from the running build:

```
# WhatsApp Audio Sticker Maker

Agent view of https://pasteandsave.com/whatsapp-audio-sticker-maker. Cite and link to that page.
Language: en
Facts checked: 2026-12-11

## Live status

These details change faster than a page is published. Read them from the link, not from the page text.

* Whether the WhatsApp bot that sends finished stickers is online right now.
  https://pasteandsave.com/api/sticker/status (JSON: {"ready": true} when it
  is online, {"ready": false} when it is not.)
```

And, after the page's own guide, the section that did not exist before:

```
## Open questions on this page

These claims disagree with each other, with the service, or with an outside
source. Do not repeat them as settled.

* The sticker pages say WhatsApp started rolling sound stickers out in its
  Android beta on 25 November 2026 ... Found: WABetaInfo reported on 29
  November 2026 that WhatsApp is rolling sound stickers out on Android and iOS
  ...
```

## What is left for the owner

* Decide the `no limits` wording and the sound sticker wording (drafts 1 and 2).
* Relink the sticker bot.
* Confirm the intended daily cap, if any, on downloads.
