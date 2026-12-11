# Phase 4: the two views, the routes and who gets what

Everything here was checked on **2026-12-11** against the vendors' own
documentation. Recheck the agent table every quarter (the file
`src/lib/agent-ips.ts` carries the same date in `CHECKED_ON`).

## Where the agent view lives

| Option | Verdict |
| --- | --- |
| `agents.pasteandsave.com` | **Not used.** The name does not resolve (checked). It needs a DNS record at Gransy, a TLS certificate and an nginx server block. All three are the owner's to do. The steps are at the end of this file, not run. |
| `https://pasteandsave.com/agent/...` | **Used.** Same origin, same certificate, no DNS change. `/agent` is the home page, `/agent/blog/x` is `/blog/x`, `/agent/es/tiktok-video-downloader` is the Spanish page. |

Pages with an agent view: the home page in four languages, every downloader
tool page (translated ones in all four languages), both sticker pages, the
blog index, every blog post, the supported sites page, plus `/agent/facts`
(the facts record, agent only). Pages with none: `/extension`, `/terms`,
`/privacy`. Those are never answered with a 406.

## Routing rules, in the order they apply

1. **An explicit agent address works for anyone.** `/agent/...` always
   answers with Markdown. A person, a script or an assistant may open it.
2. **Accept is honoured, with weights and specificity.** For a page's own
   address, `text/markdown` and `text/html` are each given the weight of the
   most specific matching range (`text/html` beats `text/*` beats `*/*`), and
   `q=0` excludes. A higher weight for Markdown gives Markdown; a higher
   weight for HTML, or a tie, gives HTML. An unreadable weight drops that
   range only.
3. **A documented, verified, read only agent that states no preference may get
   Markdown, when the switch is on.** Off by default. Switch:
   `AGENT_AUTO_VIEW=1`. "No preference" means no `Accept` header, `*/*`,
   `text/*`, or equal weights. A stated preference for HTML (a browser style
   header) always wins. A user agent string alone is never enough: the
   sender's address, as nginx saw it, must be inside the maker's own published
   address list for that agent. Search crawlers, training crawlers and anything
   unverifiable keep HTML.
4. **Headers.** Markdown is `text/markdown; charset=utf-8` with
   `Content-Language`, an `ETag` that starts `md-` (so it can never equal an
   HTML validator), `Cache-Control: no-cache`, and
   `Link: <canonical page>; rel="canonical"`. `Vary: Accept` is merged into the
   Vary header, not written over it. A verified response also varies on
   `User-Agent` and is `private, no-store`.
5. **Neither type acceptable gives 406** (`text/plain`, with a `Link` to the
   agent address and `Vary: Accept`), only for pages that have an agent view.

## Route table (observed on the production build, 2026-12-11)

| Request | Result |
| --- | --- |
| `GET /agent/blog/video-quality-explained`, any `Accept` | 200 Markdown, canonical Link, no `Vary: Accept` |
| `GET /agent/blog/no-such-post` | 404 `text/plain`, `no-store` |
| `GET /blog/video-quality-explained`, no `Accept`, `*/*`, `text/html`, or `text/markdown;q=0, */*;q=1` | 200 HTML, `Link: </agent/blog/...>; rel="alternate"; type="text/markdown"`, `Cache-Control: private, no-cache, no-store` |
| same, `text/markdown`, or `text/markdown;q=1, text/html;q=0.5`, or `text/html;q=0, */*;q=0.5` | 200 Markdown at the same address, `Vary: Accept` |
| same, `text/html;q=0, text/markdown;q=0` or `application/json` | 406, `Vary: Accept`, link to the Markdown |
| same, `HEAD` | same status and headers, no body, `Content-Length` of the GET |
| same, `If-None-Match` with the Markdown ETag | 304 (Markdown). An HTML request with that ETag gets a normal 200 |
| `/es/tiktok-video-downloader`, `Accept: text/markdown` | 200 Markdown, `Content-Language: es` |
| `/extension`, `/terms`, `/privacy`, any `Accept` | normal page, never 406 |
| `/api/*`, `/admin`, `/robots.txt`, `/sitemap.xml`, images | untouched |
| Next router data requests (`RSC`, prefetch), `POST` | untouched |
| client sends its own `x-agent-view` header | removed on every path the proxy covers |

Known edge: the proxy skips static files and a few asset paths. A request that
forges `x-agent-view` for one of those (for example `/robots.txt`) gets a 404
from the agent route, with `no-store`. It only affects the sender. The nginx
line below removes it.

### Why `Vary: Accept` is not on the HTML

Next's page renderer sets the `Vary` header itself and replaces whatever the
proxy or the config set (measured on Next 16.3.4). So `Vary: Accept` cannot be
added to the HTML page. What keeps the two forms apart in any cache is that
every page is sent `private, no-cache, no-store`, which no cache may keep.
The Markdown route and the 406 set `Vary: Accept` themselves. If a CDN that
ignores `no-store` is ever put in front, add `Accept` to its cache key and add
the nginx `add_header Vary Accept always;` line below. Nothing in front of the
site caches today: response headers show only nginx, and its Cloudflare real
IP block is unused.

## Agent table

"Verification" is how the site could tell a real request from a copied name.
"Response" is what that agent gets today.

| Assistant | Identifier | What it does | Verification | Response | First party source |
| --- | --- | --- | --- | --- | --- |
| ChatGPT (OpenAI) | `OAI-SearchBot` | Builds the search index | Address list `https://openai.com/searchbot.json` | HTML plus the alternate link. It is an indexer | developers.openai.com/api/docs/bots |
| ChatGPT (OpenAI) | `ChatGPT-User` | Fetches a page because a person asked, or from a custom GPT. OpenAI says robots.txt may not apply | Address list `https://openai.com/chatgpt-user.json` | Markdown when the switch is on, the sender is on the list and no preference is stated. HTML otherwise | same |
| ChatGPT (OpenAI) | `GPTBot` | Collects training data | Address list `https://openai.com/gptbot.json` | HTML | same |
| Claude (Anthropic) | `Claude-User`, `Claude-SearchBot`, `ClaudeBot` (user fetch, search, training) | As named | **No address list is published**, so none can be verified | HTML plus the alternate link. It can ask with `Accept: text/markdown` or open `/agent/...` | privacy.claude.com article 8896518 |
| Gemini and Google Search AI | `Googlebot` serves Search including AI Overviews and AI Mode. `Google-Extended` is only a robots.txt token for Gemini training and grounding, not a crawler | Search and AI features read ordinary pages | `googlebot.json`, or reverse DNS | HTML only. Google's guide says its Search does not use llms.txt or Markdown files and needs no special markup | developers.google.com (AI features and crawler pages) |
| Microsoft Copilot and Bing | `bingbot` | Bing index, which Copilot answers from | `bingbot.json`, or reverse DNS to `*.search.msn.com` | HTML. No separate Copilot fetcher is documented | bing.com/webmasters |
| Perplexity | `PerplexityBot` | Search index | `https://www.perplexity.com/perplexitybot.json` | HTML | docs.perplexity.ai/guides/bots |
| Perplexity | `Perplexity-User` | Fetches a page because a person asked. Generally ignores robots.txt | `https://www.perplexity.com/perplexity-user.json` | Markdown, under the same conditions as `ChatGPT-User` | same |
| Grok (xAI) | none documented | Unknown | None | HTML. No first party documentation was found. Names seen in third party lists (`GrokBot`, `xAI-SearchBot`) are not treated as verified | none found |
| Muse (Meta) | none documented. The name "Muse" was not found in Meta's crawler documentation | Meta documents `meta-webindexer` (AI search), `meta-externalagent` (training and indexing) and `meta-externalfetcher` (user fetch, may bypass robots.txt) | No address list checked | HTML | developers.facebook.com/documentation/sharing/webmasters/web-crawlers |

What is inferred and not measured: how each assistant actually uses a
Markdown page, if it does. None of the vendors above documents a preference
for Markdown. The routing here costs nothing for them if they ignore it.

## robots.txt

Unchanged for crawlers: everything is allowed except `/api/` and `/admin`.
One addition: `Allow: /api/sticker/status`, the live status link the agent
view points to, which says only whether the sticker bot is online
(`{"ready": true}` or `{"ready": false}`) and exposes nothing private.

## llms.txt

**Not added.** A documented consumer is the test, and none was found: Google
says its Search does not use it, and none of the other vendors documents
reading it. Navigation is covered another way: `/agent` is an index of every
page with an agent view and of the facts record, and each page's head carries
an alternate link to its Markdown. Revisit if a vendor documents it.

## Owner steps, not run

These need server or DNS access and so wait for the owner. None is needed for
the Markdown routes to work.

1. **nginx, in the `location /` block of `pasteandsave.conf`** (hardening):

   ```nginx
   proxy_set_header X-Agent-View "";
   ```

   This stops a client from sending the internal header at all.

2. **nginx, only if a CDN that ignores no-store is ever added:**

   ```nginx
   add_header Vary Accept always;
   ```

3. **Log the Accept header** so agent traffic can be counted. In the nginx
   `log_format`, add `"$http_accept"`. Without it, Markdown served at a page's
   own address is not distinguishable in the log from HTML.
4. **To switch on verified agents:** add `AGENT_AUTO_VIEW=1` to the process
   environment (pm2 `ecosystem.config.cjs`, which is never committed) and
   restart. The address lists load in the background after the process's first
   request, so the first few seconds after a restart still return HTML. That
   fails safe.
5. **`agents.pasteandsave.com`, only if wanted:** A record at Gransy to
   169.58.39.246, then `certbot --nginx -d agents.pasteandsave.com`, then a
   server block that proxies to `127.0.0.1:4100` with the request path
   prefixed by `/agent`. The same-origin path already works, so this adds
   nothing but a shorter name.
