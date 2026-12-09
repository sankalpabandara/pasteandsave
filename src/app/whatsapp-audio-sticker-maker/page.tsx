import StickerPage, { stickerMetadata, type StickerPageContent } from "@/components/StickerPage";
import {
  AUDIO_STICKER_FAQS,
  AUDIO_STICKER_GUIDE,
  AUDIO_STICKER_HERO,
  AUDIO_STICKER_META,
  AUDIO_STICKER_PATH,
  AUDIO_STICKER_QUICK_STEPS,
  AUDIO_STICKER_SOURCES,
  AUDIO_STICKER_STEPS,
} from "@/content/audio-sticker-guide";
import { VOICE_STICKER_PATH } from "@/content/voice-sticker-guide";

// Rendered per request like the other tool pages, so the ad codes in the
// markup are the ones saved in the admin panel now, not at build time.
export const dynamic = "force-dynamic";

const content: StickerPageContent = {
  path: AUDIO_STICKER_PATH,
  meta: AUDIO_STICKER_META,
  hero: AUDIO_STICKER_HERO,
  quickLead: "Make a WhatsApp audio sticker",
  quickSteps: AUDIO_STICKER_QUICK_STEPS,
  stepsHeading: "From clip to sticker in three steps",
  steps: AUDIO_STICKER_STEPS,
  howToName: "How to make a WhatsApp sticker with sound",
  features: [
    "Make a WhatsApp sticker with sound from a video on your phone",
    "Make a sticker from a TikTok, Instagram, Facebook or YouTube link",
    "Pick the start and the length, up to 10 seconds",
    "Drag the square crop over the part you want",
    "Dub the sticker with your own voice, recorded or from an audio file",
    "Keep the clip's own sound quietly under your voice",
  ],
  guide: AUDIO_STICKER_GUIDE,
  faqs: AUDIO_STICKER_FAQS,
  sources: AUDIO_STICKER_SOURCES,
  sibling: {
    href: VOICE_STICKER_PATH,
    label: "WhatsApp voice sticker maker",
    blurb: "Put your own voice on a sticker. Record yourself or choose an audio file.",
  },
};

export const metadata = stickerMetadata(content);

export default function AudioStickerMakerPage() {
  return <StickerPage content={content} />;
}
