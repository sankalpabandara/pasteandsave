# Phase 7: measurement, rollout and rollback

Every observation in this file is **PENDING**. Nothing has been deployed, so
no day 7, 14 or 30 result exists. This is the plan and the worksheet.

## The metric

Primary: the share of valid, unbranded, good fit answers that recommend
PasteAndSave. Definition, scoring fields, the 20 frozen questions and the
120 attempt worksheet are in [question-bank.md](question-bank.md) and
[worksheet-wave0.csv](worksheet-wave0.csv). Secondary metrics: cited pages,
branded fact accuracy, poor fit recommendations (target 0).

Starting point: **UNMEASURED.** The only earlier figure is informal: 1 of 7
unbranded queries named PasteAndSave on 28 November 2026
([ai-citation-baseline.md](../ai-citation-baseline.md)).

## Order of work

| Step | When | Needs |
| --- | --- | --- |
| Run wave 0 on the live site **before anything is deployed** | day minus 1 | an authorised search enabled session on each surface |
| Deploy the change with `AGENT_AUTO_VIEW` off | day 0 | the owner's go ahead to push, which auto deploys |
| Run wave 1 | day 7 | same |
| Run wave 2 | day 14 | same |
| Run wave 3 | day 30 | same |

Without wave 0 nothing after it can be read as a change. If it cannot be run
first, say so in the report and treat wave 1 as the baseline instead, with the
deploy date written next to it.

## Staggered rollout

Three stages, so that a problem shows up before it is everywhere.

| Stage | What changes | Earliest | Gate to move on |
| --- | --- | --- | --- |
| 1 | The code ships. `/agent/...` addresses exist, every page carries its alternate link, `Accept` negotiation works. Verified agent routing is **off** | day 0 | Day 1: no rise in 5xx or 406 in the access log, the live matrix passes against the deployed site |
| 2 | The three open conflicts are settled and drafts 1 to 3 go in, starting with the sticker pages | day 3 to 7 | The owner has confirmed the wording. This is the owner's decision, not a date |
| 3 | `AGENT_AUTO_VIEW=1`: verified user fetchers (ChatGPT-User, Perplexity-User) get Markdown when they state no preference | day 14 at the earliest | The access log shows real requests from those two, no errors, and nobody reports a broken page |

Also stagger by page group where that helps reading the result: ship the
priority page (WhatsApp audio sticker maker) and its sibling first, the
downloader tool pages next, the blog last. Leaving the blog's alternate links
off for the first 14 days gives a rough comparison group. It is rough: the
groups differ in topic, and the numbers are small.

## What else changes the answer

Read any movement against these, because none of them is controlled:

* The assistants' own models and search indexes change without notice.
* The WhatsApp sound sticker launch is news right now, and drives interest in
  the sticker pages whatever this site does.
* The site's own SEO work in the same weeks (new pages being indexed, the
  indexing requests already made).
* Two waves seven days apart on three runs each have wide intervals (see the
  table in the question bank).

## Review at day 7, 14 and 30

Fill the right hand column as the days pass.

| Day | Look at | Decision rule | Observation |
| --- | --- | --- | --- |
| 7 | Wave 1. Share of invalid attempts. Poor fit recommendations. Branded facts wrong. Access log: requests to `/agent/` and any `Accept: text/markdown` (needs the log format change). 5xx and 406 counts | If more than a quarter of attempts are invalid, fix the protocol first. Any poor fit recommendation or any "no limits" answer is investigated before anything else | PENDING |
| 14 | Wave 2. Primary metric against wave 0 and wave 1. Search Console clicks and impressions for the sticker pages. Bing Webmaster AI Performance citations (0 over the three months to 28 November) | Call a change real only if it is above about 15 points, or the same direction on both surfaces and on the held out questions | PENDING |
| 14 | Stage 3 gate: real `ChatGPT-User` and `Perplexity-User` requests in the log, no problems | Switch on `AGENT_AUTO_VIEW=1`, or leave it off and say why | PENDING |
| 30 | Wave 3 and the held out questions, read for the first time. Primary metric, cited pages, branded accuracy. Referral visits from assistants in analytics | If the held out questions did not move with the rest, report the gain as fitted to the questions, not as real | PENDING |

## Honest limits of this plan

* The hand run waves measure assistants as a user would meet them, so they need
  a person or an authorised session. A weekly command now exists that asks two
  assistant APIs with search on (`ops/measure-ai-visibility.mjs`, see
  [reach-system.md](reach-system.md)). It is a stand in for the apps, costs
  about $13 to $15 a month, has never been run for real, and its series must
  be kept apart from the hand run waves.
* Three runs of each question is a small sample. The result of one wave can
  say "no detectable change". It cannot say "no effect".
* It tells nothing about Google's AI features beyond what Search Console
  shows, because Google documents that they read ordinary pages.
* The question bank is English only. Spanish, Portuguese and Indonesian
  versions need native speakers to write and check them.

## Rollback procedure

Cheapest first. Each step is independent.

1. **Switch off verified agent routing** (no code change). Remove
   `AGENT_AUTO_VIEW` from the process environment and restart the app
   (`pm2 restart pasteandsave --update-env`). Effect: only explicit
   `/agent/...` addresses and `Accept: text/markdown` still give Markdown.
2. **Remove the whole feature.** It is one commit. Revert it:

   ```powershell
   git revert <commit>
   git push origin main
   ```

   The server deploys it within about two minutes. Then check:
   `curl -I https://pasteandsave.com/agent` should be 404, and a request for
   a page with `Accept: text/markdown` should return HTML. Tests that pin the
   feature (`test/agent-view.test.mjs`) are removed by the same revert.
3. **If the deploy fails to build,** the auto deploy does not retry the same
   revision. Reset the server to the last good one:
   `git reset --hard <last good sha>` in `/opt/pasteandsave`, then wait for
   the next run (log `/var/log/pasteandsave-deploy.log`).
4. **robots.txt:** the only change is one extra `Allow: /api/sticker/status`.
   It is removed by the same revert.

No data is written by this feature, no database changes, and no existing URL
changes meaning, so there is nothing to migrate back.
