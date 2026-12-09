// The words on /whatsapp-voice-sticker-maker: the page's search snippet, the
// guide under the tool, and its questions. Written for people who search for
// putting their own voice on a WhatsApp sticker (December 2026). Kept as data
// so the tests can hold it to the site's writing rules.
//
// The page shares its tool with /whatsapp-audio-sticker-maker, with the Your
// voice choice already selected. The words here are different on purpose, so
// the two pages answer two different searches.

import type { GuideSection } from "./audio-sticker-guide";

export const VOICE_STICKER_SLUG = "whatsapp-voice-sticker-maker";
export const VOICE_STICKER_PATH = `/${VOICE_STICKER_SLUG}`;

export const VOICE_STICKER_META = {
  title: "WhatsApp Voice Sticker Maker: Dub Stickers Free",
  description:
    "Put your own voice on a WhatsApp sticker. Pick a clip from a video or link, record yourself or choose an audio file, and get a sticker that speaks. Free.",
  keywords: [
    "whatsapp voice sticker",
    "whatsapp voice sticker maker",
    "dub whatsapp sticker",
    "add voice to whatsapp sticker",
    "sticker with my voice",
    "record voice on whatsapp sticker",
    "voice over sticker maker",
    "whatsapp audio dubbing sticker",
  ],
};

export const VOICE_STICKER_HERO = {
  h1: "WhatsApp Voice Sticker Maker",
  tagline:
    "Pick a clip, record your voice over it or choose an audio file, and get a WhatsApp sticker that speaks in your voice.",
};

/** The very short steps right under the tool, for anyone to follow at a glance. */
export const VOICE_STICKER_QUICK_STEPS: string[] = [
  "Choose a video, or paste a link.",
  "Pick the part you want.",
  "Tap Your voice under Sound.",
  "Record, or choose an audio file.",
  "Tap Make sticker and copy the code.",
  "Send it in our WhatsApp group.",
];

/** The three steps under the tool, also the page's HowTo data. */
export const VOICE_STICKER_STEPS: { title: string; body: string }[] = [
  {
    title: "Pick the clip",
    body: "Choose a video from your phone or paste a link. Set where the sticker starts and how long it runs. Two to six seconds is plenty.",
  },
  {
    title: "Add your voice",
    body: "Under Sound, tap Your voice. Tap Record your voice and speak over the clip after the count of three, or choose an audio file. Tap Preview to hear it with the clip.",
  },
  {
    title: "Send the code",
    body: "Tap Make sticker and copy the code. Send it in our WhatsApp group and our bot answers with your sticker, voice included, within a few seconds.",
  },
];

export const VOICE_STICKER_GUIDE: GuideSection[] = [
  {
    id: "how-to",
    heading: "How to put your voice on a WhatsApp sticker",
    paragraphs: [
      "Dubbing a sticker means swapping its sound for yours. Speak over a funny clip, give a pet video a voice, or add a line to a silent animation. The whole job happens on this page and nothing needs installing.",
    ],
    steps: [
      "Choose a video on your phone, or paste the link of a TikTok, Instagram Reel, Facebook video or YouTube Short.",
      "Move the start slider to the moment you want and set the length. Match the length to what you plan to say.",
      "Under Sound, tap Your voice.",
      "Tap Record your voice and allow the microphone when your phone asks. After 3, 2, 1 the clip plays without its sound and you speak over it. Tap Stop when you are done.",
      "Tap Preview to hear your voice with the clip. If the timing is off, tap Record again.",
      "Tap Make sticker, copy the code, and send it in our WhatsApp group. Our bot answers with your sticker.",
    ],
  },
  {
    id: "record-or-file",
    heading: "Record your voice or choose an audio file",
    paragraphs: [
      "Recording works best in a quiet room with the phone about a hand's width from your mouth. If you already have the voice, tap Choose an audio file instead. A voice note saved from a chat, a recording from your voice recorder app, or a song all work.",
    ],
    points: [
      "MP3, M4A, WAV, OGG, OPUS, AAC, AMR and most other audio files work, up to 8 MB.",
      "Only the first 11 seconds are used, and a sticker is at most 10 seconds long.",
      "A video file works too. Only its sound is taken.",
      "A quiet voice is lifted a little, and a loud one is kept from crackling.",
    ],
  },
  {
    id: "keep-original",
    heading: "Keep the clip's own sound under your voice",
    paragraphs: [
      "By default your voice takes the place of the clip's sound. Turn on Keep the clip's own sound quietly and the original plays softly under your voice, so a song or a crowd stays in the background. A clip with no sound simply gets your voice.",
    ],
  },
  {
    id: "timing",
    heading: "Get the timing right",
    paragraphs: [],
    points: [
      "Your voice starts when the clip starts. If you spoke late, record again and start right at the count.",
      "A voice longer than the clip is cut where the clip ends. A shorter voice leaves the rest of the clip quiet.",
      "Tap Preview to hear your voice with the clip before you make the sticker.",
      "Short lines land best. One sentence, then the sticker plays again.",
    ],
  },
  {
    id: "any-language",
    heading: "Dub in any language",
    paragraphs: [
      "Speak Sinhala, Tamil, English, Hindi, Malayalam or anything else. The sticker keeps exactly what you say. It is a quick way to send a family joke, a greeting or a birthday wish in your own voice.",
    ],
  },
  {
    id: "ideas",
    heading: "Ideas for voice stickers",
    paragraphs: [],
    points: [
      "A pet video with the voice you imagine for it.",
      "A birthday or festival greeting for a family group.",
      "A one line reply to a friend, over a reaction clip.",
      "A silent animation with a sound effect you made yourself.",
      "Only use clips you made or are allowed to share.",
    ],
  },
  {
    id: "in-whatsapp",
    heading: "How you get the sticker in WhatsApp",
    paragraphs: [
      "When your sticker is ready, the page shows a code that starts with PASTEANDSAVE. Send it in our WhatsApp group and our bot answers with the sticker, sound included. Tap it and add it to your favourites.",
      "Everyone in the group can see your phone number and the stickers posted there. If you would rather keep your number private, save the clip as MP4 and make the sticker yourself in WhatsApp.",
    ],
  },
  {
    id: "privacy",
    heading: "What happens to your voice",
    paragraphs: [
      "Your voice is sent to our server only when you record it or choose a file. It is checked, made into a short sound file and used once. It is deleted as soon as your sticker is made, or after ten minutes if you never make one.",
      "The finished sticker, with your voice in it, waits on our server until our bot sends it, or for one hour if the code is never used, and is then deleted.",
    ],
  },
];

export const VOICE_STICKER_FAQS: { q: string; a: string }[] = [
  {
    q: "Can I put my own voice on a WhatsApp sticker?",
    a: "Yes. Under Sound on this page, tap Your voice, then record yourself or choose an audio file. Make the sticker, send the code in our group, and the sticker you get back speaks in your voice.",
  },
  {
    q: "Is the voice sticker maker free?",
    a: "Yes. There is no account and nothing to install. You can make five WhatsApp stickers a day.",
  },
  {
    q: "Which audio files can I use?",
    a: "Most audio files work, including MP3, M4A, WAV, OGG, OPUS, AAC and AMR, up to 8 MB. Only the first 11 seconds are used. A video file also works, and its sound is taken.",
  },
  {
    q: "Can I keep the original sound too?",
    a: "Yes. Turn on Keep the clip's own sound quietly. Your voice stays clear and the original plays softly underneath.",
  },
  {
    q: "How long can a voice sticker be?",
    a: "Up to 10 seconds. Two to six seconds suits a sticker best. A voice longer than the clip is cut where the clip ends.",
  },
  {
    q: "Why can I not record my voice?",
    a: "Your browser is blocking the microphone. Allow it for this site in your browser settings and try again. Some apps open links in a small built in browser that has no microphone, so open the page in Chrome or Safari. You can also record a voice note on your phone and tap Choose an audio file.",
  },
  {
    q: "Does the voice sticker maker work on iPhone?",
    a: "Yes, you can use the page on an iPhone. If recording does not start, record in the Voice Memos app and use Choose an audio file. The sticker arrives finished through our WhatsApp group, so it works the same as on Android.",
  },
  {
    q: "Is my voice recording kept?",
    a: "No. It is used once and deleted as soon as your sticker is made, or after ten minutes if you never make one. The finished sticker waits for our bot and is deleted after one hour at most.",
  },
];
