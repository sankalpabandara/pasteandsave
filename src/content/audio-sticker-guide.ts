// The words on /whatsapp-audio-sticker-maker: the page's search snippet, the
// guide under the tool, and its questions. Written to answer what people type
// into Google about WhatsApp stickers with sound (December 2026). Kept as data
// with no imports, so the tests can hold it to the site's writing rules.
//
// Facts checked on 4 December 2026 against WABetaInfo and Engadget (linked in
// SOURCES). Sound stickers are new and still rolling out, so recheck the
// version number and the iPhone answer before changing them.

export const AUDIO_STICKER_SLUG = "whatsapp-audio-sticker-maker";
export const AUDIO_STICKER_PATH = `/${AUDIO_STICKER_SLUG}`;

export const AUDIO_STICKER_META = {
  title: "WhatsApp Audio Sticker Maker: Make Stickers With Sound",
  description:
    "Make a WhatsApp audio sticker from a TikTok, Reel, YouTube clip or a video on your phone. Pick the moment, keep the sound, then finish it in WhatsApp.",
  keywords: [
    "whatsapp audio sticker maker",
    "whatsapp sound sticker",
    "how to make sound stickers on whatsapp",
    "whatsapp stickers with sound",
    "audio sticker whatsapp",
    "sound sticker maker online",
  ],
};

export const AUDIO_STICKER_HERO = {
  h1: "WhatsApp Audio Sticker Maker",
  tagline:
    "Paste a link or choose a video, pick the few seconds you want, and save a square clip with its sound, ready for WhatsApp's sticker maker.",
  answer:
    "WhatsApp now lets you make stickers that play sound. The feature is rolling out in the WhatsApp beta for Android: you make a sticker from a video and keep its sound or add your own. This page cuts the exact moment you want from a TikTok, Reel, YouTube video or a clip on your phone, as a square video up to 10 seconds long with the sound kept, so it is ready to turn into a sticker.",
};

/** The three steps under the tool, also the page's HowTo data. */
export const AUDIO_STICKER_STEPS: { title: string; body: string }[] = [
  {
    title: "Get the clip",
    body: "Paste a link or choose a video from your phone. Pick where the clip starts and how long it runs, then tap Make clip. The clip saves to your phone.",
  },
  {
    title: "Open the sticker maker",
    body: "In any WhatsApp chat, tap the sticker button, then Create. Choose the clip you just saved.",
  },
  {
    title: "Keep the sound and send",
    body: "Tap the sound button at the top of the editor and keep the clip's own sound, or add another. Then send it.",
  },
];

export type GuideSection = {
  id: string;
  heading: string;
  paragraphs: string[];
  /** A numbered list, shown after the paragraphs. */
  steps?: string[];
  /** A plain list, shown after the paragraphs. */
  points?: string[];
};

export const AUDIO_STICKER_GUIDE: GuideSection[] = [
  {
    id: "how-to",
    heading: "How to make a WhatsApp sticker with sound",
    paragraphs: [
      "A sound sticker is a short moving sticker that plays a few seconds of audio when someone taps it. You make it inside WhatsApp, from a video on your phone. The hard part is usually getting the right few seconds, in the right shape, with the sound still in it. That is the part this page does.",
    ],
    steps: [
      "Copy the link of the TikTok, Instagram Reel, Facebook video or YouTube Short you want, or keep a video on your phone ready.",
      "Paste the link above, or tap Choose video. Move the start slider to the line you want and set the length. Two to six seconds works best.",
      "Tap Make clip. You get a square MP4 with the sound, saved to your phone.",
      "Open WhatsApp and any chat. Tap the sticker button next to the text box, then tap Create and choose the clip.",
      "Tap the sound button at the top of the editor. Keep the clip's original sound, or use Add sound to pick a sound effect, a file from your phone, or a voice note you record there.",
      "Send it. To keep it handy, tap the sticker in the chat and add it to your favourites.",
    ],
  },
  {
    id: "do-stickers-have-sound",
    heading: "Do WhatsApp stickers have sound now?",
    paragraphs: [
      "Yes, but not for everyone yet. WhatsApp started rolling out sound stickers in its Android beta, version 2.26.47.1, on 25 November 2026. Ordinary stickers are still silent. A sticker with sound shows a small speaker button.",
      "Sound stickers stay muted until someone taps them, so they never surprise a busy group. Tap one and it plays its sound. Like every other message, they are end to end encrypted.",
    ],
  },
  {
    id: "beta",
    heading: "How to join the WhatsApp beta on Android",
    paragraphs: [
      "Sound stickers are in the beta first, so you need the beta version of WhatsApp to make them. Joining is free and you keep all your chats.",
    ],
    steps: [
      "Open the Google Play Store and search for WhatsApp Messenger.",
      "Open its page and scroll down to Join the beta. Tap Join.",
      "Wait a few minutes, then come back to the same page and tap Update.",
      "Open WhatsApp, go to any chat and check the sticker panel for Create.",
    ],
    points: [
      "If Play Store says the beta is full, try again a few days later. Places open up from time to time.",
      "To leave later, go back to the same page and tap Leave. You return to the normal version at the next update.",
    ],
  },
  {
    id: "no-sound-button",
    heading: "Why there is no sound button on my sticker maker",
    paragraphs: [
      "WhatsApp turns new features on in small groups of accounts, even inside the beta. So two people on the same beta version can see different things. If you joined the beta and the sound button is still missing, update WhatsApp again from Play Store and check back over the next days. There is no setting that switches it on early.",
      "Also make sure you have the newest beta. Open the WhatsApp page in Play Store and tap Update if the button is there.",
    ],
  },
  {
    id: "iphone",
    heading: "Can I make WhatsApp audio stickers on iPhone?",
    paragraphs: [
      "Not yet. In December 2026 sound stickers are only in the Android beta. WhatsApp usually brings features like this to iPhone after Android, but it has not said when. You can still use this page on an iPhone to cut and save the clip, ready for the day it arrives.",
    ],
  },
  {
    id: "packs-and-groups",
    heading: "Sound sticker packs, downloads and group links",
    paragraphs: [
      "Search results are full of sound sticker packs, download sites and WhatsApp group links that promise ready made stickers. Some websites ask you to join their WhatsApp group and send a code, and a bot in the group posts your sticker back.",
      "Those bots run on unofficial copies of WhatsApp, which break WhatsApp's rules, so their numbers can be banned and the group can vanish overnight. Everyone in a group can also see your phone number. Making the sticker yourself in WhatsApp keeps your number private and works for as long as WhatsApp does.",
    ],
  },
  {
    id: "any-language",
    heading: "Audio stickers in Malayalam, Tamil, Hindi or any language",
    paragraphs: [
      "Ready made packs mostly cover English and a few big languages. A sticker you make yourself can say anything, in any language: a line from a Malayalam film, a Tamil comedy scene, a Hindi song, a Sinhala reel, or a family member's voice note.",
      "Find the clip on YouTube, TikTok, Instagram or Facebook, paste the link above and cut the line you want. Keep it short, so the words land before the sticker loops.",
    ],
  },
  {
    id: "animated",
    heading: "How to make an animated WhatsApp sticker without sound",
    paragraphs: [
      "In the beta, follow the same steps and simply leave the sound off in WhatsApp's editor: the video you choose in Create becomes a moving sticker. Without the beta, a sticker app from Play Store can turn the same clip into a moving sticker pack that you add to WhatsApp.",
    ],
  },
  {
    id: "chatgpt",
    heading: "Can ChatGPT make WhatsApp stickers?",
    paragraphs: [
      "ChatGPT can draw a sticker style picture if you describe it, and you can save that picture and turn it into a sticker with Create. It cannot hand you a moving sticker with sound. For a sticker that talks, start from a real clip or record your own voice in WhatsApp's editor.",
    ],
  },
  {
    id: "tips",
    heading: "Tips for a clip that works as a sticker",
    paragraphs: [],
    points: [
      "Two to six seconds is plenty. One clear line or one sound beats a whole scene.",
      "Keep the face or the subject in the middle. The clip is cropped to a square, so the edges are lost.",
      "If the subject is off to one side, switch off Square crop to keep the whole picture, then move it in WhatsApp's editor.",
      "Pick a moment where the sound is loud and clear. Quiet speech is hard to hear from a phone speaker.",
      "Only use clips you made or are allowed to share.",
    ],
  },
];

export const AUDIO_STICKER_FAQS: { q: string; a: string }[] = [
  {
    q: "Is this audio sticker maker free?",
    a: "Yes. Paste a link or choose a video, pick the moment and save the clip. There is no account and nothing to install.",
  },
  {
    q: "How long can a WhatsApp sound sticker be?",
    a: "WhatsApp has not published a limit. This page makes clips from 1 to 10 seconds, and two to six seconds suits a sticker best.",
  },
  {
    q: "Why does my sound sticker play with no sound?",
    a: "Sound stickers start muted. Tap the speaker button on the sticker to hear it. If it still makes no sound, the clip may have been silent, so try a moment where the sound is loud.",
  },
  {
    q: "Can I add my own voice to a sticker?",
    a: "Yes. In WhatsApp's sticker editor, tap the sound button and choose Add sound, then record a voice note. You can also choose an audio file saved on your phone.",
  },
  {
    q: "Which videos can I make a sticker from?",
    a: "Any video on your phone, or a link from TikTok, Instagram, Facebook, YouTube, X and the other sites PasteAndSave supports.",
  },
  {
    q: "Is my video kept after the clip is made?",
    a: "No. The video and the clip are deleted from our server as soon as the clip is saved to your phone. Anything never collected is deleted automatically, within two hours at most.",
  },
  {
    q: "Do the people I send it to need the beta?",
    a: "You need the beta to make a sound sticker. People receiving it see it as a sticker with a speaker button. How it plays on older versions of WhatsApp can vary while the feature is new.",
  },
];

export const AUDIO_STICKER_SOURCES: { label: string; href: string }[] = [
  {
    label: "WABetaInfo: WhatsApp is rolling out sound stickers on Android",
    href: "https://wabetainfo.com/whatsapp-is-rolling-out-new-sound-sticker-messages-on-android/",
  },
  {
    label: "Engadget: WhatsApp is testing stickers with sound",
    href: "https://www.engadget.com/2327763/whatsapp-is-testing-stickers-with-sound/",
  },
];
