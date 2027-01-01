// Talks to the campaign's address (src/app/api/campaign/route.ts) from the page.

/** Says what the visitor did, or asks where their visit is now when there is nothing to say. */
export function askCampaign(said?: { do: string; preview?: string; r?: string }): Promise<Response> {
  if (!said) return fetch("/api/campaign", { cache: "no-store" });
  return fetch("/api/campaign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(said),
    // Still gets there when the tap that causes it opens WhatsApp.
    keepalive: true,
  });
}
