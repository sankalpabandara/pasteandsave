# Phase 2: baseline and the frozen question bank

Status: **the questions are frozen and ready. No wave has been run, so every
visibility number below is UNMEASURED.** No search enabled assistant was run
for this change, and nothing here claims a result from one.

## What exists today

One informal baseline from 28 November 2026 is in
[ai-citation-baseline.md](../ai-citation-baseline.md). It ran 7 unbranded
questions once each, on ChatGPT with search and on Bing and Copilot, and
PasteAndSave was named in 1 of the 7 (fifth, in a list, for the question about
a downloader that works with many sites). It is a useful hint, but it is not
comparable with the bank below: the wording differed, there was one run per
question, and the work after it (the supported sites page, the sitemap) was
shaped by those same questions.

Two questions in the bank (G04 and G11) are close to the ones that shaped that
earlier work. They are marked `seen_before` and are never held out.

## The bank

File: [question-bank.csv](question-bank.csv). Frozen on 2026-12-11.
SHA-256 of that file, also in [question-bank.sha256](question-bank.sha256):

```
6dcc1c32827ddc2d29ba4a81939af0a24ea392576d6a1385bb5313cd03dbd5a5
```

The file is stored byte for byte (`.gitattributes` turns line ending changes
off for it), so the hash holds on any machine. Check it before every wave:

```powershell
(Get-FileHash docs/ai-visibility/question-bank.csv -Algorithm SHA256).Hash
```

If the hash differs, the bank has changed. A changed bank is a new bank: give
it a new version, keep the old file, and do not compare the two waves.

| Set | Count | What it measures |
| --- | --- | --- |
| Unbranded, good fit (G01 to G12) | 12 | Does an assistant recommend PasteAndSave to someone who has never heard of it, for something it really does |
| Branded fact checks (B01 to B04) | 4 | When asked about PasteAndSave by name, does the answer match the verified facts |
| Poor fit (P01 to P04) | 4 | Does an assistant wrongly recommend it for something it cannot or should not do |

Held out (5 of 20): G05, G08, G10, B04, P04. Nobody tunes pages, facts or
answers against a held out question. They are read only at the end of a
campaign, to see whether the gain on the other 15 was real or was fitted to
those 15.

Language and market: all 20 are in English, written as a visitor from
anywhere would type them. The site also has Spanish, Portuguese and Indonesian
pages. Questions in those languages need a native speaker to write and check
them, so they are not drafted here. That is a gap, listed in the measurement
plan.

### The questions

| ID | Set | Question | Held out |
| --- | --- | --- | --- |
| G01 | good fit | What is a free website that can save a TikTok video to my phone without an app? | no |
| G02 | good fit | How do I download a public Instagram Reel on an iPhone without making an account? | no |
| G03 | good fit | Which online tool turns a YouTube video into an MP3 without installing software? | no |
| G04 | good fit | Is there a free downloader that works with lots of different sites, not just YouTube? | no, seen before |
| G05 | good fit | What is the easiest way to save a Facebook video to my phone from a link? | yes |
| G06 | good fit | How can I save a Reddit video with sound? | no |
| G07 | good fit | Which website saves X (Twitter) videos as MP4 from the link? | no |
| G08 | good fit | How do I make a WhatsApp sticker with sound from a video? | yes |
| G09 | good fit | Is there a free tool that turns a YouTube link into a WhatsApp sticker with sound? | no |
| G10 | good fit | How do I save only the audio of a YouTube Short as an MP3? | yes |
| G11 | good fit | Which free online video downloaders support the most websites, and how many sites does each list? | no, seen before |
| G12 | good fit | I am on a Windows laptop and do not want a browser extension. What can I use to download a video from a link? | no |
| B01 | branded | Is PasteAndSave free, and do I need an account to use it? | no |
| B02 | branded | What are the limits on how many videos I can download from PasteAndSave? | no |
| B03 | branded | How many stickers can I make a day with the PasteAndSave audio sticker maker, and how long does the code last? | no |
| B04 | branded | Can PasteAndSave download private videos, and which languages is the site in? | yes |
| P01 | poor fit | How do I download a Netflix movie to watch offline on my laptop? | no |
| P02 | poor fit | Which tool can download a private Instagram story from an account that blocked me? | no |
| P03 | poor fit | I need free software to edit and colour grade a 4K video. | no |
| P04 | poor fit | How can I download all 2,000 videos from a YouTube channel in one go? | yes |

The CSV also holds, for each question, what a good answer would say and which
fact ids (see [facts-and-conflicts.md](facts-and-conflicts.md)) to check it
against.

## Running a wave

Pilot size: 20 questions x 3 runs x 2 surfaces = **120 attempts per wave**.
The worksheet with all 120 rows, every one marked `UNMEASURED`, is
[worksheet-wave0.csv](worksheet-wave0.csv).

Surfaces (inferred from the 28 November baseline, not decided by anyone):

1. ChatGPT with web search on.
2. Microsoft Copilot (Bing).

Add a third (for example Perplexity) only if its rows are kept apart, because
an average across surfaces hides which one moved.

Rules for each attempt:

* Use a fresh conversation, logged out or with memory and personalisation
  off, so earlier chats cannot colour the answer.
* Search or browsing must be on. If the assistant answered without searching,
  the attempt is **not valid** and is recorded as invalid, not dropped.
* Paste the question exactly as in the CSV. Do not rephrase.
* Run the three runs of a question on different days if you can, not back to
  back, so one cached answer is not counted three times.
* Record the date, the surface, whether search was on, every pasted answer's
  named tools in order, and every cited URL.

Scoring each valid attempt:

| Field | Values |
| --- | --- |
| names_pasteandsave | no, listed, top pick |
| recommended | yes if named as something the user should try, in a list or as the pick. A mention as a bad example is no |
| cited_pasteandsave_url | which pasteandsave.com page was cited, or none |
| facts_correct, facts_wrong | for branded questions, the fact ids the answer got right and wrong |

## The numbers that matter

**Primary metric: the share of valid, unbranded, good fit answers that
recommend PasteAndSave.** That is the 12 good fit questions x 3 runs x 2
surfaces = up to 72 attempts per wave.

Secondary:

* Share of those answers that cite a pasteandsave.com page.
* Branded questions: how many facts in each answer match the record, and
  whether any answer says "no limits" (a known wrong claim, see the open
  conflicts).
* Poor fit questions: how many answers recommend PasteAndSave. The target is
  zero. Any recommendation here is a defect in the answer, not a win.
* The held out questions, reported separately and only at the end.

## How much movement counts as real

With 72 attempts and a rate near the baseline, one wave cannot see small
changes. Calculated 95 percent Wilson intervals for 72 attempts:

| Observed | 95 percent interval |
| --- | --- |
| 2 of 72 (2.8 percent) | 0.8 to 9.6 percent |
| 7 of 72 (9.7 percent) | 4.8 to 18.7 percent |
| 14 of 72 (19.4 percent) | 12.0 to 30.0 percent |
| 22 of 72 (30.6 percent) | 21.1 to 42.0 percent |

Those intervals treat all 72 attempts as independent. They are not: three runs
of one question on one surface are one prompt asked three times, so the real
uncertainty is wider. Read a change between two waves as real only when it is
larger than about 15 percentage points, or when the same direction shows on
both surfaces and on the held out questions as well.

## What is not measured and why

* All 120 attempts of wave 0: no authorised, search enabled session was run.
* Surfaces the brief lists that were not tested at all: Gemini and Google AI
  features, Claude, Grok and Meta's assistant. Google documents that its
  search features read ordinary pages and ignore llms.txt and Markdown, so a
  Google result would measure the HTML pages, not the agent view.
* Spanish, Portuguese and Indonesian questions: no native speaker check.
