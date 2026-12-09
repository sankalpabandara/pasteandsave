import StickerPage, { stickerMetadata, type StickerPageContent } from "@/components/StickerPage";
import { AUDIO_STICKER_PATH } from "@/content/audio-sticker-guide";
import {
  VOICE_STICKER_FAQS,
  VOICE_STICKER_GUIDE,
  VOICE_STICKER_HERO,
  VOICE_STICKER_META,
  VOICE_STICKER_PATH,
  VOICE_STICKER_QUICK_STEPS,
  VOICE_STICKER_STEPS,
} from "@/content/voice-sticker-guide";

// Rendered per request like the other tool pages, so the ad codes in the
// markup are the ones saved in the admin panel now, not at build time.
export const dynamic = "force-dynamic";

const content: StickerPageContent = {
  path: VOICE_STICKER_PATH,
  meta: VOICE_STICKER_META,
  hero: VOICE_STICKER_HERO,
  quickLead: "Put your voice on a WhatsApp sticker",
  quickSteps: VOICE_STICKER_QUICK_STEPS,
  stepsHeading: "From clip to voice sticker in three steps",
  steps: VOICE_STICKER_STEPS,
  howToName: "How to put your own voice on a WhatsApp sticker",
  features: [
    "Record your voice over a clip, with a three second count in",
    "Or choose an audio file such as a voice note, a recording or a song",
    "Hear your voice with the clip before you make the sticker",
    "Keep the clip's own sound quietly under your voice",
    "Make the sticker from a video on your phone or a TikTok, Instagram, Facebook or YouTube link",
  ],
  guide: VOICE_STICKER_GUIDE,
  faqs: VOICE_STICKER_FAQS,
  sibling: {
    href: AUDIO_STICKER_PATH,
    label: "WhatsApp audio sticker maker",
    blurb: "Make a sticker that plays the clip's own sound, and read how WhatsApp sound stickers work.",
  },
  initialSound: "dub",
};

export const metadata = stickerMetadata(content);

export default function VoiceStickerMakerPage() {
  return <StickerPage content={content} />;
}
