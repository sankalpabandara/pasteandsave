# The Sri Lanka campaign

New visitors from Sri Lanka who open the WhatsApp Status compressor are first
asked to share our film, "සිරිපාලගේ නොමිලේ ආප්ප කඩේ", on their Status. They get it
from our own WhatsApp number, share it, come back, say so, and the compressor
opens. Going on without sharing is there at every step. Everybody else gets the
page as it always was.

Nobody can see whether the film was really posted. WhatsApp tells us that it
took the film from us, and mostly also that the phone has it. Sharing it is the
visitor's own word, and the page, the admin panel and the privacy policy say so.

## Switching it on and off

Everything is on `/admin/campaign`: the switch, the texts, the film, the
countries, the times and the limits. A change counts from the next page that is
opened. The settings are in `data/campaign.json` on the server, which a release
leaves alone. Without that file the campaign is off. The switch also takes back
every code that is still waiting.

Two links there show the campaign even while it is off:

- **Look at it without WhatsApp**: the steps move on by themselves, nothing is sent.
- **Try it with your own WhatsApp**: the real thing, with the real film.

They work for a day, from any country, and are not counted.

Nobody who is through is asked again because a text, the film, the name or the
version changed.

## When the page is open to everybody

The compressor never waits for the campaign. The page is the ordinary one when:

- the campaign is off, has not begun or is over
- the server has no secret to sign cookies with
- the film is missing, or is not one WhatsApp takes as it is
- our WhatsApp is not connected, or its program does not know the campaign yet
- the day's films are used up (300 in 24 hours)
- the visitor's country is not on the list, or not known
- the visitor was through before

If our WhatsApp goes away in the middle of a visit, the page says so and makes
going on without sharing its main button.

## How it works

What was there before, and is used again:

- One Next.js site and one WhatsApp program (`ops/wabot`) on the same server.
  They share one folder, `/var/lib/pasteandsave/stickers`. There is no database
  and no Cloudflare in front, so nothing had to be migrated.
- WhatsApp is connected through Baileys, as a linked device of our spare number.
  It tells us when a message arrives, when WhatsApp takes or refuses one of ours,
  and when a phone has it.
- Codes that connect a browser with a chat, and the sending of clips.
- The country comes from the address, looked up in a list on our own server
  (`data/dbip-country-lite.mmdb`). Nothing the browser says about it counts.
- Videos are compressed in the visitor's own browser. What the server can hold
  back is the tool on the page and the sending to WhatsApp
  (`/api/sticker/clip`), and it holds back both.

| Step | Written down by | State |
| --- | --- | --- |
| A visitor the campaign is for sees the panel | site | `NEW_VISITOR`, `ELIGIBILITY_CHECKED`, `CAMPAIGN_LOCKED` |
| The button gets a message: `UNLOCK` and 16 characters, good once and for 30 minutes | site | `CODE_ISSUED` |
| The visitor presses Send, the message arrives | bot | `CODE_RECEIVED` |
| The film is on its way | bot | `VIDEO_SEND_PENDING` |
| WhatsApp's server took it. The visitor also gets the message on how to share it | bot | `VIDEO_SENT` |
| The phone told WhatsApp that it has it | bot | `VIDEO_DELIVERED` |
| "I've Shared the Video" | visitor | `USER_SHARE_CONFIRMED`, `ACCESS_UNLOCKED` |
| "Continue Without Sharing", or the other way on before the film | visitor | `ACCESS_GRANTED_WITHOUT_SHARING` |
| The time of a code is over, or the switch took it back | site | `CODE_EXPIRED`, `RETRY_AVAILABLE` |
| WhatsApp refused the film, or said nothing for a minute | bot | `VIDEO_DELIVERY_FAILED`, `RETRY_AVAILABLE` |

Which state can follow which is one table in `src/lib/campaign-store.ts`.
"I've Shared" works only after `VIDEO_SENT`.

### What is kept

| What | Holds | For |
| --- | --- | --- |
| Cookie `pas-campaign` | a random number, the visit | 2 days |
| Cookie `pas-campaign-lang` | the chosen language | 2 days |
| Cookie `pas-status` | a signature that somebody is through, not who | 365 days, can be changed |
| Cookie `pas-ref` | that the visit from a shared link was counted, only when that is switched on | 30 days |
| `campaign/visits` | the steps of one visit, under a name made from the cookie | 2 days after the last step |
| `campaign/codes` | codes that wait for their message | until used, or 30 minutes |
| `campaign/past.jsonl` | when a forgotten visit began and which steps it reached | stays, for the counts |
| `campaign/films.json` | when the last films went out | 24 hours |
| The bot's memory | who got how many films | 24 hours, or until it restarts |
| `wabot-auth` | WhatsApp's keys for each chat, filed under the number. The library needs them | while the number is linked |

No number, address or message text is in the campaign's files, and the bot's log
puts "someone" in the place of every number.

### Limits

| What | Now | Where to change it |
| --- | --- | --- |
| Time of a code | 30 minutes | admin |
| Codes for one visit | 5 | admin |
| Films for one person in a day | 3 | admin |
| Films for everybody in 24 hours | 300 | admin |
| New visits from one address in an hour | 500, then the page simply opens | `src/app/api/campaign/route.ts` |
| Requests of one visit in 10 minutes | 400 | the same file |

## Setting it up

| Variable | Needed | What for |
| --- | --- | --- |
| `ADMIN_SESSION_SECRET` | yes, is set already | the campaign's cookies are signed with a key made from it |
| `CAMPAIGN_SECRET` | no | a key of its own, 16 characters or more. People who were through are asked again when it changes |
| `STICKER_STORE_DIR` | no, has the right default on the server | the folder shared with the bot |
| `CAMPAIGN_FILE` | no | another place for the settings, used in tests |

nginx stays as it is.

Putting it live:

1. Push to `main`. The site builds and restarts by itself within a few minutes.
   The campaign is off, so nothing changes for visitors.
2. Update the bot, see "Install or update" in `ops/wabot/README.md`. Until then
   the site sees an older bot and keeps the page open.
3. Open `https://pasteandsave.com/hd`. It has to lead to the compressor. The film
   shows this address, so post the film nowhere before it works.
4. On `/admin/campaign`, use "Try it with your own WhatsApp" on a real phone, and
   go through "On real phones" below.
5. Switch it on.

Going back: the switch. It works at once and needs no release. To take the
campaign out of the site, revert its commit. The files under `campaign/` can
then be deleted.

## Another film

A film is three files with one new name, letters, numbers and hyphens only:

- `media/<name>.mp4` goes to the visitors. Make it with our own compressor at
  720p, at most 60 seconds. Anything else is not accepted.
- `public/film/<name>.mp4` is a light copy to watch on the page, about 6 MB.
- `public/film/<name>.jpg` is its first picture.

Push them, then choose the film on `/admin/campaign` under "What WhatsApp sends".
A higher version there starts the counts again. Always take a new name:
browsers keep the two files in `public/film` for a year.

## What it cannot do

- See a Status, or know whether somebody posted the film.
- Always know that the film arrived. A phone that is off says so later, and when
  the bot restarts in between, that answer is lost. "Sent" is enough to go on.
- Promise that the caption comes along when the film is forwarded. It can be
  copied on the page, and our address is in the film's last picture.
- Know the country for certain. A VPN or a new address can be placed wrongly.
- Recognise somebody in another browser, or after they deleted their cookies.
  They see the campaign once more and can go on without sharing. The same goes
  for people who used the compressor before the campaign began: nothing was
  remembered about them.
- Protect our number for certain. A number that sends too much can be blocked.
  The limits above keep the sending low, and only people who write first get an
  answer.

## Decided here, please check

- The film is the 59.5 second cut, because one Status of up to 60 seconds goes
  through best. The whole story is 107.8 seconds and would need two.
- It goes out at 720p and 23 MB. On a phone's screen that measured practically
  the same as the original (VMAF, phone model), at half the weight of 1080p.
- The caption has the long address. Change it to `https://pasteandsave.com/hd` on
  the admin page once that works.
- The Tamil texts, and the small Sinhala lines that were not in the approved
  copy, were written for this page. Somebody who speaks the language should read
  them. `src/content/campaign.ts` says which ones are approved.
- Counting visits from shared captions is built and switched off.

## Tests

```
node --test test/campaign.test.mjs test/campaign-bot.test.mjs
```

The first file covers who is asked, the signed values, codes, every step, the
counts and the approved texts. The second runs the bot's part with a stand in for
WhatsApp (`test/fake-whatsapp.mjs`); no test sends a real message.
`node selftest.mjs` in `ops/wabot` checks the same against the real library.

### On real phones

These need people with phones, and are open until somebody has done them:

- [ ] Android with WhatsApp and Chrome: get the film, forward it to My status, come back, go on
- [ ] iPhone with WhatsApp and Safari, the same
- [ ] The caption comes along with the film, on both
- [ ] The film on the Status looks as sharp as in the chat
- [ ] From inside Facebook, Instagram and TikTok
- [ ] A computer without WhatsApp: send the message from the phone by hand
- [ ] Slow mobile internet, and closing the browser while the film is on its way
- [ ] Sinhala and Tamil letters look right

## What changed

New:

- `src/content/campaign.ts`: the texts
- `src/lib/campaign-rules.ts`, `campaign-store.ts`, `campaign.ts`: settings and who is asked, visits and codes, and what connects them with the site
- `src/app/api/campaign`, `src/app/api/admin/campaign`, `src/app/admin/campaign`
- `src/components/StatusCampaign.tsx`, `ask-campaign.ts`, `admin/CampaignButtons.tsx`, `admin/CampaignEditor.tsx`
- `ops/wabot/campaign.mjs`
- `media/siripala.mp4`, `public/film/siripala.mp4`, `public/film/siripala.jpg`
- `test/campaign.test.mjs`, `test/campaign-bot.test.mjs`, `test/fake-whatsapp.mjs`

Changed:

- `src/app/whatsapp-status-video-compressor/page.tsx`: shows the panel or the compressor
- `src/app/api/sticker/clip/route.ts`: refuses a video from somebody who is not through
- `src/components/StatusVideoMaker.tsx`: carries the page's pass. Compressing is untouched
- `src/app/privacy/page.tsx`: the campaign, its cookies, and WhatsApp's keys
- `next.config.ts`: the address `/hd`, and how long browsers keep the film
- `ops/wabot/index.mjs`, `lib.mjs`, `selftest.mjs`: the new codes, receipts, no numbers in the log, and senders forgotten after a day
- `src/app/admin/AdminShell.tsx`, `src/lib/sticker-codes.ts`, `src/lib/rate-limit.ts`, and the tests that go with them
