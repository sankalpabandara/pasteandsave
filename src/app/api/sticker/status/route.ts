import { readBotStatus } from "@/lib/sticker-codes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Whether our WhatsApp bot is up. The page asks before anyone makes a sticker,
// so a visitor is told up front when they will get the clip as an MP4 and no
// code, instead of finding out at the end. Public by design: it says only
// yes or no.
export async function GET() {
  const status = readBotStatus();
  // clips: whether it can also send Status clips in a private chat.
  return Response.json({ ready: status !== null, clips: Boolean(status?.number) }, { headers: { "Cache-Control": "no-store" } });
}
