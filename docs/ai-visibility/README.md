# Human pages and an agent view: PasteAndSave

Date: **2026-12-11**. Target: https://pasteandsave.com (the project in this
folder; the brief left the target blank and this was the open project).

## Where things stand

* **Live:** the agent view (everything in the table below), pushed as commit
  `8e386d2` and deployed on 2026-12-11 at 08:02 (log line "deployed 8e386d26
  and healthy"). Checked on the live site: `/agent` and the pages under it
  return Markdown, `Accept: text/markdown` works, `application/pdf` gets 406,
  normal pages are unchanged, `robots.txt` carries the new allow line.
* **Live since 2026-12-25, on the owner's word:** the level 2 batch: status
  page, facts JSON, OpenAPI file, tool server, crawler log, AI reach admin page
  and daily question inbox. See [reach-system.md](reach-system.md). The weekly
  measurement command is in the repo too, but nothing runs it.
* **Passed in a local production build before that push:** every test file, 49
  of 49 security checks, TypeScript clean, ESLint 0 errors. Details in
  [tests.md](tests.md).
* **Needs the owner:** three wording decisions, nginx changes, the decision on
  the weekly measurement (it costs about $13 to $15 a month), and directory
  listings for the tool server.
* **Unmeasured:** every visibility number. The weekly measurement has never
  been run for real. No search enabled assistant was run. The fresh session
  comprehension test was not run.

## Feasibility verdict

**Feasible, and done with the smallest change that works.** The site already
serves complete, readable HTML without JavaScript, so nothing had to be fixed
for an assistant to read it. What was missing was a stable, citable, compact
form of the same facts, with sources and dates, and a way to ask for it.

| What the brief asks for | Verdict |
| --- | --- |
| Two views of the same pages, human and agent | Done: HTML and Markdown at the same address by `Accept`, plus `/agent/...` for anyone |
| `agents.<domain>` subdomain | **Not possible without the owner**: the name does not resolve, DNS is at Gransy. The same origin `/agent/` path is used instead |
| Send Markdown to known agents with no stated preference | Built, **off by default**. Works only for verified ChatGPT-User and Perplexity-User. Claude has no published addresses to verify |
| Help Google's AI features | Not applicable: Google documents that Search and its AI features read ordinary pages and ignore llms.txt and Markdown |
| llms.txt | Not added: no vendor documents using it |
| One facts source with sources and dates | Done for the agent view, with tests that pin the numbers to the code and the page prose |
| Answer specific customer questions | Three drafts, two blocked on owner decisions |
| Measure the effect | Plan and frozen question bank done, no wave run |

## Evidence behind the verdict (checked 2026-12-11)

| Question | Evidence | Finding |
| --- | --- | --- |
| Is the content readable without JavaScript? | Raw HTML of each main page type, scripting off | Yes: 677 to 2,258 words per page, language and canonical set, JSON LD present |
| Was there any agent surface? | `/llms.txt`, `/llms-full.txt`, `/agent`, `/agents`, `/.well-known/ai.txt`, `/blog/<slug>.md` | All 404 |
| Is anything caching in front of the site? | Response headers, nginx config read only | No. nginx only. Pages are `private, no-store`. A Cloudflare real IP block exists in nginx but nothing routes through it |
| Can the subdomain exist? | `nslookup agents.pasteandsave.com` | Does not resolve |
| Which agents can be verified? | First party documentation of OpenAI, Anthropic, Google, Microsoft, Perplexity, Meta, xAI | OpenAI, Perplexity, Google and Bing publish address lists. Anthropic does not. xAI and Meta's assistant have no usable documentation. Details in [agents-and-routing.md](agents-and-routing.md) |
| Do the facts agree with each other? | Page copy, code constants, outside sources | Three conflicts. See [facts-and-conflicts.md](facts-and-conflicts.md) |
| Can a client reach private data through the new routes? | Scan of 54 agent pages and the facts page | None. One leak (repo paths in the facts) was found and fixed |

## The change, in priority order

| # | Change | State |
| --- | --- | --- |
| 1 | Markdown agent view at `/agent/...`, and the same content at a page's own address when `Accept` prefers it, with weights, specificity and `q=0`; 406 when neither type is acceptable; `Vary`, `ETag`, `Link` done correctly | Built, tested |
| 2 | Every page with an agent view links to it from its head (`rel="alternate" type="text/markdown"`) and from the `Link` header | Built, tested |
| 3 | The facts record: 17 facts each with a public source, scope, date and recheck trigger; 3 open conflicts printed on the pages they touch | Built, tested |
| 4 | The sticker pages' live status link `/api/sticker/status`, allowed in robots.txt | Built, tested |
| 5 | Tests that pin the numbers in the code, the facts and the page prose together | Built |
| 6 | Verified agent routing (`AGENT_AUTO_VIEW=1`) | Built, tested, **off** |
| 7 | Decide the three conflicts and publish the answer drafts | Owner |
| 8 | Three nginx lines (hardening, logging) | Owner, [steps](agents-and-routing.md) |
| 9 | Run wave 0 before deploying, then waves at day 7, 14 and 30 | Owner or authorised session |

Not changed: any visible design, page copy, sitemap entry or existing test.
New routes: `/agent` and everything under it. `robots.txt` gained one line.

## Changed files

Edited: `next.config.ts` (one rewrite), `src/proxy.ts` (negotiation, never a
proxy rewrite), `src/i18n/meta.ts` (alternate link helper), `src/app/robots.ts`,
and one line each in `src/app/[tool]/page.tsx`, `src/app/blog/page.tsx`,
`src/app/blog/[slug]/page.tsx`, `src/app/supported-sites/page.tsx`,
`src/components/StickerPage.tsx`.

New: `src/lib/negotiate.ts`, `src/lib/agent-ips.ts`, `src/lib/agent-view.ts`,
`src/content/facts.ts`, `src/app/agent/[[...path]]/route.ts`,
`test/agent-view.test.mjs`, and this folder.

## The documents

| File | Phase |
| --- | --- |
| this file | 1, and the summary |
| [question-bank.md](question-bank.md), `question-bank.csv`, `question-bank.sha256`, `worksheet-wave0.csv` | 2 |
| [facts-and-conflicts.md](facts-and-conflicts.md) | 3 |
| [agents-and-routing.md](agents-and-routing.md) | 4 |
| [answers-and-review.md](answers-and-review.md) | 5 |
| [tests.md](tests.md) | 6 |
| [measurement.md](measurement.md) (also the rollback) | 7 |
| [reach-system.md](reach-system.md) (status, tool server, inbox, weekly measurement, cost quote) | level 2 |

## Things worth knowing before deploying

* **Pushing to `main` deploys to production** (a server job checks every two
  minutes). That is why nothing was pushed.
* A build failed once during this work on a Google Fonts download, unrelated
  to the change, and passed on retry. The deploy job does not retry a failed
  revision, so a transient font failure on the server can block a deploy until
  someone resets it. That risk exists today, with or without this change.
* The address lists for verified agents load in the background after the
  process's first request, so right after a restart the first few seconds
  return HTML. That fails safe.
* `Vary: Accept` cannot be put on the HTML pages: Next's renderer replaces the
  Vary header. Isolation rests on pages being `no-store`. If a CDN that ignores
  that is added later, key its cache on `Accept`.
* The facts record is English only. The translated Markdown pages link to it.
* Separate from this work: the blog index headline on the live pages has one
  word in a gradient, which the site's own style rules rule out. It was left
  alone.
