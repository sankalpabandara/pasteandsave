# Phase 5: answer drafts and the daily review

Nothing in this file is published. These are drafts for the owner to approve.
They follow the site's writing rules: plain words, no dashes, no stock phrases,
and no claim of "no ads". Each answer is built only from the verified facts in
[facts-and-conflicts.md](facts-and-conflicts.md), and each says which facts it
rests on.

Rules kept: no invented reviews, no hidden instructions for models in any
page, and no near duplicate pages. Each answer below is a short entry for an
existing FAQ list, not a new page.

## Draft 1: Does PasteAndSave have limits?

Status: **blocked until the owner confirms the wording.** The site says in
several places that there are "no limits", and the service enforces limits
(open conflict `no-limits-wording`).

Question: Are there limits on how much I can download?

Draft answer:

> Yes, a few. One person can start up to 12 downloads a minute and have 2
> running at the same time. A playlist link lists up to 25 videos. We have not
> set a daily cap on downloads. The WhatsApp sticker makers are different:
> they allow 5 stickers a day.

Rests on: `rate`, `sticker-daily`. Sources: the facts record at
`/agent/facts`, and the sticker page FAQ.
Owner must confirm: that there is no daily cap on downloads (none was found in
the code reviewed, but nobody has confirmed it is intended), and that the rest
of the site's "no limits" wording is changed to match.
Where: one entry on the home page FAQ (English). Translations need a native
check before they go out.

## Draft 2: Will my sticker play its sound for everyone?

Status: **blocked until the owner checks WhatsApp's own release notes** (open
conflict `sound-sticker-rollout`). The sticker pages say sound stickers are in
the Android beta, and WABetaInfo reported a wider rollout on 29 November 2026.

Question: Will the person I send a sticker to hear its sound?

Draft answer:

> It depends on their WhatsApp app. WhatsApp is rolling sound stickers out in
> stages, so some people can hear them and some cannot yet. If a friend cannot
> hear it, tap Save the clip as MP4 and send them the video, which always
> plays with sound.

Rests on: `sticker-sound-support`, `sticker-what`. Sources: the sticker page,
and https://wabetainfo.com/whatsapp-launches-sound-sticker-messages-on-android-and-ios/
(29 November 2026).
Owner must confirm: the current rollout state from WhatsApp itself, and that
the longer section "Do WhatsApp stickers have sound now?" on the page is
rewritten to match. The "Save the clip as MP4" step is on the page today.
Where: one entry on both sticker pages' FAQ lists.

## Draft 3: What can PasteAndSave not save?

Status: **ready for review.** Every sentence is already a verified fact.

Question: What kinds of video will PasteAndSave not save?

Draft answer:

> It saves public videos only. A private post, or one you need to log in to
> see, cannot be fetched, because the tool sees what a logged out browser
> sees. It will not ask for your password. We ask you to save only videos you
> own, have permission to use, or that are licensed for reuse. Our supported
> sites page lists 1,079 sites, and a site that is not listed can still work,
> so the list is a minimum, not a promise.

Rests on: `public-only`, `permission`, `sites-count`. Sources:
https://pasteandsave.com/terms, https://pasteandsave.com/supported-sites, the
TikTok page FAQ.
Why it matters: it is the answer an assistant needs to decline a poor fit
request (questions P01 and P02 in the bank) without guessing.
Where: one entry on the home page FAQ.

## The daily editorial review

Owner: the site owner (recorded as `SITE_OWNER` in `src/content/facts.ts`).
About ten minutes. Write one line a day in a file named `review-log.md` in this
folder: the date, what was checked and what changed.

1. **Run the facts test.** `node --test test/agent-view.test.mjs`. It fails
   when a limit in the code no longer matches the facts or the sticker page
   text. A failure is the prompt to decide which side is right and fix the
   other.
2. **Read the live status.** Open `/api/sticker/status` and compare it with the
   sticker page's offline note. If the bot's state changed, update the open
   conflict `sticker-delivery` and the page note.
3. **Check dates.** Open `/agent/facts`. Any fact whose `Checked` date is more
   than 90 days old is rechecked against its source, then given a new date.
   The "Recheck when" line names what should make you look sooner.
4. **Settle one open question.** Pick the oldest entry under "Open questions",
   get the evidence it asks for, then change its status to `resolved` in
   `src/content/facts.ts` with the source and date in the commit message.
5. **Watch what changed outside.** For the sticker pages, search for the latest
   WhatsApp sound sticker news. For the downloader pages, check that the
   supported sites count still matches the engine version on the server.
6. **Spot check three questions.** Ask three non held out questions from the
   bank on one surface. Write down only what you see: who was named, which
   pages were cited, which facts were wrong.
7. **After any deploy that touched a page,** run the live matrix against the
   deployed site: `BASE_URL=https://pasteandsave.com node --test test/agent-view.test.mjs`.
   It makes about 150 page requests, so run it off peak.

Every Monday also: reread the agent table in
[agents-and-routing.md](agents-and-routing.md) against the vendors' pages and
change the date in `src/lib/agent-ips.ts` (`CHECKED_ON`) when it is done.

What the review does not do: write praise, add reviews, or add text meant for
models and not for people. If a fact is wrong, fix the fact. If a page is
unclear, fix the page.
