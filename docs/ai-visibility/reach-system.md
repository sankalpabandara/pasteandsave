# Level 2: status, a tool server for assistants, a daily inbox, a weekly measurement

Built **2026-12-11**, live since **2026-12-25**, when the owner asked for it to
be pushed. The one part that does not run is the weekly measurement, because it
costs money. The agent view itself (the Markdown pages) is live since commit
`8e386d2`. See [README.md](README.md).

Changed on the way out, because the site had moved on in those two weeks:

* Eight failure codes the panel already called the link's own fault were not on
  the status page's list, four of them seen when a link is checked (a link cut
  short, a video not shown yet, members only, an age check in the visitor's own
  country). They would have counted against a healthy site. A test now keeps the
  two lists in step.
* The first start fills the AI reach page and the status record by itself. They
  used to wait for the next full daily check.
* `/status` and `/supported-sites` joined the one page list that IndexNow, the
  page checker and the agent view all read.

## What was asked for, and what this is

The ask: make it advanced, post and update content daily, have bots receive it,
create more questions, and find secret ways to reach AI assistants and GPTs.

There are no secret ways, and three things that sound like secrets were not
built on purpose:

| Idea | Why it was not built |
| --- | --- |
| Hidden text or text only bots can see | Cloaking. Google's spam policy names it, and an assistant that finds it can drop the site |
| A fresh AI written post every day | Scaled content with no added value is a named spam policy, whatever tool wrote it. A page earns a visit only if it says something new |
| Auto posting or auto answering on Reddit, Quora or social | Those sites ban it, and an answer nobody checked puts a wrong claim under the site's name |

What helps is boring and checkable: current facts that a machine can read,
stated sources, honest status, and a way to ask the site questions directly.
That is what was built. Daily updates are real, because the numbers behind
them change daily. Nothing publishes on its own.

## The pieces

| Piece | Address or file | What a bot or a person gets | State |
| --- | --- | --- | --- |
| Status page | `/status`, `/agent/status`, `/api/status` | Which of 12 major sites are working today, from the link checks visitors ran in the last 7 days. A site needs 20 checks to get a rating. Private and removed posts never count against a site | Built, tested |
| Facts as JSON | `/api/facts`, `/api/facts?topic=limits` | The same checked facts as the agent view, each with its source, plus the open questions | Built, tested |
| OpenAPI description | `/openapi.json` | 3.1 description of the three read only endpoints, for tools that import one (GPT Actions and similar) | Built, tested |
| Tool server (MCP) | `/mcp` | Five read only tools: `get_service_facts`, `check_site_support`, `get_platform_status`, `get_sticker_bot_status`, `get_page_markdown`. Speaks the 2026-07-28 revision and the older ones | Built, tested |
| Crawler log | `data/crawls.jsonl`, written by `src/proxy.ts` | Which assistants and search engines read which real pages. Bot name, kind, path, and whether Markdown was asked for. Nothing else | Built, tested |
| AI reach page | `/admin/reach` (admin only) | Visits from assistants and search engines, bot reads, and the question inbox | Built, tested |
| Daily job | runs inside the existing SEO autopilot cycle (every 24 hours) | Rewrites the status log, the reach snapshot and the inbox. Cannot stop the SEO cycle if it fails | Built, tested |
| Question inbox | `data/answer-queue.json`, shown on `/admin/reach` | Questions found in the numbers, each with a draft built only from checked facts and measured numbers. Approve, reject or send back to draft. **Publishes nothing** | Built, tested |
| Weekly measurement | `ops/measure-ai-visibility.mjs` | Asks the frozen 20 question bank to two assistant APIs with web search on, scores the answers, keeps them. **Costs money, spends nothing unless told to** | Built, tested, **never run for real** |

## What a bot meets, in order

1. `robots.txt` allows `/`, `/api/sticker/status`, `/api/status`, `/api/facts`
   and blocks the rest of `/api/` and `/admin`.
2. Every page names its Markdown twin in its head and in a `Link` header.
3. `/agent` (and `Accept: text/markdown`) gives the Markdown. The home page
   Markdown now lists the live endpoints: status, facts, the tool server and
   the OpenAPI file.
4. `/mcp` answers the five tools. No login, no state, no writes. 120 requests
   a minute per address.

## The tool server

It is stateless, as the 2026-07-28 revision requires: no handshake, no
session. A client sends the protocol version in a header and in the body, and
the method name in a header. A mismatch gets a 400 with the code the spec
names, an unsupported version gets a 400 that lists what is supported, and an
unknown method gets a 404. Clients on 2025-03-26, 2025-06-18 and 2025-11-25
still work through `initialize`. A browser page on another origin is refused
with a 403.

What the tools cannot do, by design and by test: they open no link, call no
other server, write nothing, and return no repo path or personal data.
`check_site_support` only reads the published list of 1,079 sites and the
status table. It never opens the address it is given, so it cannot be used to
reach another machine.

Not done, and why: a "server card" file (the standard is final but the
address it should live at is still disputed), and the registry and directory
listings. Those are owner steps, below.

## The daily inbox

Each day the job looks for four kinds of question:

| Kind | Found from | Draft answer |
| --- | --- | --- |
| A site that is not working | Status page numbers | Built from the measured rate and the most common failure, with the status page address |
| Why links to a site fail | Event log, failures caused by the link, 28 days, a cause needs 8 checks | One candidate per site, listing its top causes, built from fixed plain explanations of each failure code |
| Where an assistant sends visitors | Referrals from assistants, 28 days, a page needs 10 visits | **None.** It says what a person has to do: ask the assistant, read its answer |
| What people search | Search Console queries that start like a question, 20 or more impressions | The checked facts that match the question, word for word, or **none** if no fact matches |

A draft that breaks the writing rules (a dash, a stock word) is dropped, and
the reason is kept. A decision is never undone by a later run: an approved
answer keeps the text it was approved with, a rejected item stays rejected.
A draft nobody has seen for 30 days is removed.

On the real event copy from the server (59,642 events) the first run found 9
candidates from real data: two sites below working (TikTok and Facebook), five
link failure groups and two assistant landing pages. The search question kind
needs Search Console, which was not connected in this test, so it was only
tried with two made up sample queries to prove the matching and the drafts. It
has not run on real search data. Whether Search Console is connected on the
server was not checked.

## The weekly measurement and what it costs

Run by hand today. Nothing schedules it.

```powershell
node ops/measure-ai-visibility.mjs                 # plan and cost only, the default, sends nothing
node ops/measure-ai-visibility.mjs --probe --yes   # one question per provider, to measure the real cost
node ops/measure-ai-visibility.mjs --run --yes     # the full bank, once per provider
node ops/measure-ai-visibility.mjs --summary       # read saved results, sends nothing
```

A real run needs `--yes`, a key in the environment (`OPENAI_API_KEY` and or
`ANTHROPIC_API_KEY`), and a plan whose worst case is under `--max-usd`
(default 4). It stops by itself if the next answer could pass the cap. The
bank is checked against its hash first, so a changed bank is refused.

**The quote.** Prices read from the providers' own pricing pages on
2026-12-11. Web search is $10 per 1,000 searches on both. Token counts per
answer are assumed (20,000 in, 1,500 out) until a probe measures them.

| Provider and model | Per answer | One run of 20 questions |
| --- | --- | --- |
| OpenAI `gpt-6.2-sol` ($2 in, $10 out per million tokens), up to 3 searches | about $0.075 to $0.085 | about $1.50 to $1.70 |
| Anthropic `claude-sonnet-5-5` ($2 in, $10 out), up to 3 searches | about $0.075 to $0.085 | about $1.50 to $1.70 |
| Both, once a week | | about **$3.00 to $3.40 a run, $13 to $15 a month** |
| Anthropic `claude-haiku-5-5` instead ($0.10 in, $0.50 out) | about $0.02 to $0.03 | about $0.45 to $0.65 |

These are planning figures, not measurements. The first probe replaces them
with real ones.

**What it does and does not measure.** It asks an API with search turned on.
ChatGPT and Claude the apps add their own instructions, memory, models and
ranking, so this is a stand in, and the series must never be merged with a
hand run wave on the real apps. It scores only what the text decides: whether
the site is named, where, and whether a pasteandsave.com page is cited. A
mention is not a recommendation, so every answer that names the site is put
on a list for a person to read, and the branded answers always are, because
fact checks need a person. Three runs on different days is still a small
sample: read a change as real only above about 15 points.

## What the numbers say today (measured, 11 December 2026)

* ChatGPT sent the site 1,741 visits over its history, more than Google's 942.
  By month: 145 in July, 744 in August, 566 in September, 192 in October, 51
  in November, 43 in the first 11 days of December (about 129 for the month at
  that pace). That is a fall of about 83 percent from the peak. **The cause is
  not known from this data.** The inbox does not guess.
* Last 28 days, visits by source: Google 212, Bing 133, ChatGPT 68,
  DuckDuckGo 32, Yandex 19, Brave 9, Perplexity 5.
* Facebook dropped from 100 percent to 82 percent working in a week, with 11
  service failures coded UNKNOWN. That is the sort of thing the status page
  and inbox are for. It needs someone to look at the cause.
* The server's nginx log mixes the two sites on the machine and has no host
  field, so crawler counts from it are lower bounds. The crawler log in the app
  fixes that from now on. It has no history before it was switched on.

## Owner steps

| # | Step | Why |
| --- | --- | --- |
| 1 | Done 2026-12-25: this batch is pushed | |
| 2 | Decide whether the weekly measurement should run, with which keys, and install a timer only after the probe has measured the real cost | It spends money |
| 3 | Add `$host` to nginx's `log_format` and `proxy_set_header X-Agent-View "";` | Separates the two sites in the log, and stops a client from forging the agent header |
| 4 | Submit `/mcp` to the official MCP registry, the Claude connector directory and the ChatGPT directory | Directories are how assistants find tool servers. Everything is prepared in [listings](listings/README.md): files, text to paste, rules and what only the owner can do. Nothing has been submitted |
| 5 | Settle the three wording conflicts (`no-limits-wording`, `sticker-delivery`, `sound-sticker-rollout`) | The agent view repeats nothing it cannot support |
| 6 | Read the question inbox weekly and approve what is useful | Nothing publishes from it |
| 7 | Turn on Bing Webmaster Tools' AI Performance report (free, manual) | It shows when Copilot cites the site. No click data |
| 8 | Look into Facebook's recent drop and ChatGPT's fall since August | Both are real and unexplained |

## Rollback

Everything new is one batch. Reverting the commit removes the routes, the
page, the log writer and the job. The files under `data/` (`status-log.json`,
`ai-reach.json`, `answer-queue.json`, `crawls.jsonl`, `ai-visibility/`) are
ignored by git and can simply be deleted. The proxy change is one block that
only appends a line to the crawler log, so removing it changes nothing a
visitor sees.
