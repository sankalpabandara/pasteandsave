// The OpenAPI description of the public, read only JSON endpoints, for tools
// that import one, such as a custom GPT's Actions. Built here so a test can
// check it against the routes. No imports, so the tests can load it directly.

const stateEnum = ["working", "some-failures", "mostly-failing", "no-data"];

export function openApiDoc(base: string, topics: string[]) {
  const platform = {
    type: "object",
    properties: {
      slug: { type: "string" },
      name: { type: "string" },
      state: { type: "string", enum: stateEnum },
      label: { type: "string" },
      successRate7d: { type: ["number", "null"], description: "Share of counted checks in the last 7 days that gave a download list." },
      checks7d: { type: "integer" },
      successRate24h: { type: ["number", "null"] },
      checks24h: { type: "integer" },
      linkProblems7d: { type: "integer", description: "Failures caused by the link, never counted against the site." },
      mostCommonServiceFailure: { type: ["string", "null"] },
      lastSuccessAt: { type: ["string", "null"], format: "date-time" },
      downloaderPage: { type: ["string", "null"], format: "uri" },
    },
  };
  return {
    openapi: "3.1.0",
    info: {
      title: "PasteAndSave public facts and status",
      version: "1.0.0",
      description:
        "Read only JSON about PasteAndSave: checked facts, whether downloads work for each major site right now, and whether the WhatsApp sticker bot is online. No account, no key, no personal data.",
    },
    servers: [{ url: base }],
    paths: {
      "/api/status": {
        get: {
          operationId: "getPlatformStatus",
          summary: "Are downloads working for each major site?",
          description:
            "Status of the major sites from real link checks in the last 7 days. Links that fail because the post is private or removed are not counted against a site.",
          responses: {
            "200": {
              description: "The status of each site, with how it was worked out.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      generatedAt: { type: "string", format: "date-time" },
                      dataFrom: { type: ["string", "null"], format: "date-time" },
                      method: { type: "object" },
                      platforms: { type: "array", items: platform },
                      recentChanges: { type: "array", items: { type: "object" } },
                      humanPage: { type: "string", format: "uri" },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/facts": {
        get: {
          operationId: "getServiceFacts",
          summary: "Checked facts about PasteAndSave",
          description:
            "Facts with their source page and date checked, plus open questions: claims that disagree and should not be stated as settled.",
          parameters: [
            {
              name: "topic",
              in: "query",
              required: false,
              description: "Only the facts on one topic. Leave out for all.",
              schema: { type: "string", enum: ["all", ...topics] },
            },
          ],
          responses: {
            "200": {
              description: "The facts, each with a source and a date.",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      verified: { type: "string" },
                      topics: { type: "array", items: { type: "string" } },
                      facts: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            id: { type: "string" },
                            topic: { type: "string" },
                            statement: { type: "string" },
                            source: { type: "string", description: "The page the claim was checked against, or a plain note when it is enforced by the service itself." },
                            scope: { type: "string" },
                            verified: { type: "string" },
                            recheckWhen: { type: "string" },
                          },
                        },
                      },
                      openQuestions: { type: "array", items: { type: "object" } },
                      liveSources: { type: "array", items: { type: "object" } },
                    },
                  },
                },
              },
            },
            "400": { description: "The topic is not one of the listed topics." },
          },
        },
      },
      "/api/sticker/status": {
        get: {
          operationId: "getStickerBotStatus",
          summary: "Is the WhatsApp sticker bot online?",
          description: "True when the bot that sends finished stickers is online. When false, the clip is offered as an MP4 and no WhatsApp code is sent. clips is true when it can also send WhatsApp Status clips in a private chat.",
          responses: {
            "200": {
              description: "Whether the bot is online.",
              content: {
                "application/json": {
                  schema: { type: "object", properties: { ready: { type: "boolean" }, clips: { type: "boolean" } }, required: ["ready", "clips"] },
                },
              },
            },
          },
        },
      },
    },
  };
}
