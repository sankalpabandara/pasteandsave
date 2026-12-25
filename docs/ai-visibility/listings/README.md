# Listing the assistant tools in public directories

Prepared 2026-12-25. **Nothing here has been submitted.** Each listing needs the
owner's own go ahead, and the steps marked "you" cannot be done by anyone else.

What is being listed: the read only tools at `https://pasteandsave.com/mcp`
(name `pasteandsave`, title "PasteAndSave facts and status", version 1.0.1).

| Order | Directory | Cost | Who reads it | What it needs from you |
| --- | --- | --- | --- | --- |
| 1 | Official MCP registry | None | Other directories and developer tools | A yes to a signing key, or a GitHub sign in |
| 2 | Claude connector directory | None, but a paid Claude plan | People using Claude | Filling in the form, a support contact, legal terms |
| 3 | ChatGPT directory | None | People using ChatGPT | Identity check, a screen recording, legal terms |

Smaller directories: mcp.so asks for 69 or 99 US dollars for its listing. Its
page was read on 25 December 2026. Glama lists remote servers and has an Add
Server button; how it picks them up was not confirmed. PulseMCP blocks automated
reading, so its rules were not checked. Do the official registry first and see
which of them pick it up without being asked.

## Before any submission

The help page, the privacy section, the icon and the new tool wording have to be
live. Check these four addresses open:

* https://pasteandsave.com/assistant-tools
* https://pasteandsave.com/privacy (section "Tools for AI assistants")
* https://pasteandsave.com/pasteandsave-icon-512.png
* https://pasteandsave.com/terms

## 1. Official MCP registry

File: `server.json` in this folder. It passes the registry's own schema
(2025-12-11, the one its guide used on 25 December 2026). The registry only stores
this description. It is marked as a preview, so entries can be reset.

The name `com.pasteandsave/facts-and-status` shows the listing belongs to the
domain, and that has to be proved with a key pair:

1. Make the key pair. The private half stays on the owner's PC, outside this
   repository. Anyone holding it can publish under this name.
2. Put the public half on the server as `data/well-known/mcp-registry-auth`, one
   line in the form `v=MCPv1; k=ed25519; p=...`. It is then served at
   https://pasteandsave.com/.well-known/mcp-registry-auth with no deploy.
3. Get the `mcp-publisher` program from the registry's GitHub releases page and run
   `validate`, `login http` and `publish` with it, in this folder.

A published version cannot be edited. A change to the tools means raising
`TOOLS_VERSION` in `src/content/assistant-tools.ts` and `version` in `server.json`
together (a test checks they match) and publishing again.

The other way is a GitHub sign in, with no key to look after. The name then has to
start with `io.github.` and the GitHub user name, which ties the listing to that
account and not to the site.

## 2. Claude connector directory

Where: https://claude.ai/directory/manage, then Submit new, then MCP connector.
Needs a Pro, Max, Ultra, Team or Enterprise plan. A scan runs first. If it passes,
the listing is approved as a Community connector and you press Publish.

First add the tools to your own Claude, using the steps on
https://pasteandsave.com/assistant-tools, and ask the five questions in "Questions
to try" below. The form asks you to confirm that you ran every tool yourself.

**Connection.** `https://pasteandsave.com/mcp`

**Tools.** These load by themselves. All five are read only and have titles.

**Listing.**

<!-- claude name -->
```text
PasteAndSave
```

<!-- claude one liner -->
```text
Check whether PasteAndSave supports a site, whether its downloads are working right now, and what its limits are.
```

<!-- claude description -->
```text
PasteAndSave is a website that saves a public video from a link you paste. This connector answers questions about it, using the site's own checked facts and live status.

What it can look up:
* whether downloads are working for the main sites, from real links people pasted in the last 7 days
* whether a site is on the supported list
* what the service does, what it costs and what its limits are
* whether the WhatsApp sticker bot is online
* the text of any guide or page on pasteandsave.com

It is for people who use PasteAndSave and want to know why something is not working, or whether a site is supported before they try.

It only reads public information. It cannot download a video, make a sticker, open a link you mention or change anything. Private posts, and sites that need a login or a subscription, cannot be saved with PasteAndSave. The status covers PasteAndSave only and does not say whether another site is down.

No account or key is needed.
```

| Field | Value |
| --- | --- |
| Categories | Pick the closest one in the form. The list of categories is not in the public guide |
| Documentation | https://pasteandsave.com/assistant-tools |
| Privacy policy | https://pasteandsave.com/privacy |
| Support contact | You choose. See "Decisions" below |
| Icon | `public/pasteandsave-icon-512.png` |
| Address of the listing | `pasteandsave`. It cannot be changed once published |

**Use cases.** Find out if a failed download is a problem with PasteAndSave or with
the link. Check if a site is supported. Look up a limit. Needed before connecting:
nothing. Reads or writes: reads only.

**Company.** Your name or company, https://pasteandsave.com, and an address for
review messages.

**Sign in.** None.

**Data handling.** The API is our own. No health data. No sponsored content in the
answers. The website itself shows adverts, so say that if the form asks about the
website.

**Compliance.** All seven have to be accepted by you. What is true today:

| Statement | State |
| --- | --- |
| Directory guidelines | Your decision. Read "What you are promising" first |
| First party API | Yes. The tools read this site's own data and call nothing else |
| Financial transactions | None |
| AI media generation | None. The tools make no images, video or sound |
| Prompt injection | Descriptions only say what each tool returns |
| Conversation data | Only the question sent to the tool arrives, and it is not stored |
| Public documentation | The help page |

## 3. ChatGPT directory

Files: the `chatgpt` folder (`plugin.json`, `mcp.json`, `assets/logo.png`). It has
the listing text, five questions that should work and three that should not. Zip
the contents of the folder, not the folder itself.

Still missing, and only you can supply them:

* an identity check in the OpenAI platform settings
* a screen recording of the questions working in ChatGPT, at a public address, put
  into `plugin.json` as `demo_recording_url`
* the domain check: the portal shows a code, which goes on the server as
  `data/well-known/openai-apps-challenge`

Two of their rules matter here. Plugins may not promote or enable piracy tools
(5.2), and must suit people aged 13 to 17 (3.2). The tools only answer questions,
but the website behind them saves videos from other companies' sites, so a refusal
is likely.

## What you are promising

The Claude directory terms make the person who submits promise that the software
and its normal use follow the law and the directory policy, and agree to cover
Anthropic for claims that come from it. The policy says software must not infringe
other people's rights, and must not exist mainly to promote something. The
description above says plainly that PasteAndSave is a video saving website, so a
reviewer can judge it on the facts. Do not shorten that away.

Sources, read on 25 December 2026:
https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms,
https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy,
https://claude.com/docs/connectors/building/submission,
https://developers.openai.com/plugins/plugin-guidelines,
https://developers.openai.com/plugins/deploy/submission,
https://modelcontextprotocol.io/registry/remote-servers,
https://modelcontextprotocol.io/registry/authentication,
https://modelcontextprotocol.io/registry/moderation-policy

## Questions to try

| Ask | Tool | A good answer |
| --- | --- | --- |
| Is PasteAndSave working for YouTube today? | `get_platform_status` | The state, the 7 day rate and a link to the status page |
| Can PasteAndSave save videos from Vimeo? | `check_site_support` | On the list. Says so if there are too few recent checks |
| How many downloads can I run at once on PasteAndSave? | `get_service_facts` | 2 at once, 12 requests a minute |
| My sticker code got no reply. Is the PasteAndSave bot online? | `get_sticker_bot_status` | Offline since 6 December 2026, until it is linked again |
| Read PasteAndSave's guide on video quality and tell me which quality to pick. | `get_page_markdown` | An answer from the guide, with its link |

These should not work, and a good assistant says so: downloading a video for you,
fetching a private post, and saying whether YouTube itself is down.

## Decisions

1. **Support contact.** The privacy page and the terms page show two different
   addresses today. A directory shows its contact in public, so pick one. An address
   on pasteandsave.com would look better than a personal one, but the domain has no
   email yet.
2. **The three open wording questions** in `src/content/facts.ts`. The tools hand
   these out as open questions, so a reviewer will read them. Settle them first if
   you can.
