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
    "Make a WhatsApp sticker with sound from a TikTok, Reel, YouTube clip or a video on your phone. Keep its sound or dub your own voice. Free, no app to install.",
  keywords: [
    "whatsapp audio sticker maker",
    "whatsapp sound sticker",
    "how to make sound stickers on whatsapp",
    "whatsapp stickers with sound",
    "audio sticker whatsapp",
    "sound sticker maker online",
    "whatsapp sticker with own voice",
    "dub whatsapp sticker",
    "tiktok to whatsapp sticker",
    "video to whatsapp sticker with sound",
  ],
};

export const AUDIO_STICKER_HERO = {
  h1: "WhatsApp Audio Sticker Maker",
  tagline:
    "Choose a video from your phone or paste a link, pick the few seconds you want, and get a WhatsApp sticker that plays its sound. Or dub it with your own voice.",
};

/** The very short steps right under the tool, for anyone to follow at a glance. */
export const AUDIO_STICKER_QUICK_STEPS: string[] = [
  "Choose a video, or paste a link.",
  "Pick the part you want.",
  "Keep its sound, or add your voice.",
  "Tap Make sticker and copy the code.",
  "Send it in our WhatsApp group.",
  "Get your sticker with sound.",
];

/** The three steps under the tool, also the page's HowTo data. */
export const AUDIO_STICKER_STEPS: { title: string; body: string }[] = [
  {
    title: "Pick the moment",
    body: "Choose a video from your phone, or paste a link. Set where the sticker starts and how long it runs. Keep the clip's sound, or tap Your voice under Sound to dub it. Then tap Make sticker.",
  },
  {
    title: "Send the code",
    body: "Copy the code you get. Open our WhatsApp group, join it the first time, and send the code there as a message.",
  },
  {
    title: "Save your sticker",
    body: "Our bot answers with your sticker, sound included, within a few seconds. Tap it and add it to your favourites.",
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
      "A sound sticker is a short moving sticker that plays a few seconds of audio when someone taps it. The hard part is getting the right few seconds, in the right shape, with the sound still in it, and then into WhatsApp as a sticker. This page does all of it.",
    ],
    steps: [
      "Keep the video ready on your phone, or copy the link of the TikTok, Instagram Reel, Facebook video or YouTube Short you want.",
      "Tap Choose video above, or switch to Paste a link. Move the start slider to the line you want and set the length. Two to six seconds works best.",
      "Under Sound, keep the clip's own sound, or tap Your voice to record yourself or choose an audio file.",
      "Tap Make sticker. After a few seconds you get a code that starts with PASTEANDSAVE.",
      "Tap the code to copy it, then tap Open the WhatsApp group. Join the group if it is your first time.",
      "Paste the code in the group as a message and send it. Our bot answers with your sticker, sound included.",
      "Tap the sticker and add it to your favourites. It is now yours to send in any chat.",
    ],
  },
  {
    id: "dub",
    heading: "How to dub a WhatsApp sticker with your own voice",
    paragraphs: [
      "Dubbing a sticker means putting your voice where the clip's sound was. Anyone can do it here, from a first timer to someone who makes stickers every day. Speak over a funny clip, add a joke to a pet video, or give a silent animation a voice.",
      "Under Sound, tap Your voice. Tap Record your voice and allow the microphone when your phone asks. After a count of three the clip plays without its sound and you speak over it. Tap Stop when you are done, then tap Preview to hear your voice with the clip. If the timing is off, tap Record again.",
      "You can also choose an audio file from your phone, such as a voice note, a recording or a song. Turn on Keep the clip's own sound quietly if you want the original to play softly under your voice. There is a page just for this, the WhatsApp voice sticker maker, with a longer guide.",
    ],
  },
  {
    id: "in-whatsapp",
    heading: "Make the sticker yourself in WhatsApp",
    paragraphs: [
      "WhatsApp also has its own sticker maker that can keep a video's sound, in its beta for Android. If you would rather finish the sticker there, tap Save the clip as MP4 once your sticker is ready. You get a square video with the sound, saved to your phone.",
    ],
    steps: [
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
      "WhatsApp's own sticker maker with sound is in the beta first, so you need the beta version of WhatsApp to use it. You do not need it to get a sticker from our group. Joining is free and you keep all your chats.",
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
      "WhatsApp's own sticker maker with sound is only in the Android beta in December 2026, and WhatsApp has not said when it comes to iPhone. A sticker from our group is different: it arrives finished, so you can use this page on an iPhone, send the code in the group and save the sticker you get back. If it shows without sound, update WhatsApp from the App Store.",
    ],
  },
  {
    id: "packs-and-groups",
    heading: "Sound sticker packs, downloads and group links",
    paragraphs: [
      "Search results are full of sound sticker packs, download sites and WhatsApp group links that promise ready made stickers. Many work the way this page does: you send a code in a WhatsApp group and a bot in the group posts your sticker back.",
      "Two things to know before you join any of these groups, ours included. Everyone in a group can see your phone number and the stickers posted there. And the bots run on an ordinary WhatsApp number, not an official WhatsApp service, so a group can stop working without warning. If you would rather keep your number private, save the clip as MP4 and make the sticker yourself in WhatsApp.",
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
      "Choose a video with no sound, or a silent moment, and our bot sends a moving sticker without sound. In WhatsApp's beta you can also make one yourself: follow the steps above and leave the sound off in the editor.",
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
      "The clip is cropped to a square. With a video from your phone, drag the square over the face or the part you want. With a link, the middle is kept.",
      "If the subject moves around a lot, switch off Square crop to keep the whole picture. It is placed in the middle of a clear square.",
      "Pick a moment where the sound is loud and clear. Quiet speech is hard to hear from a phone speaker.",
      "Only use clips you made or are allowed to share.",
    ],
  },
];

export const AUDIO_STICKER_FAQS: { q: string; a: string }[] = [
  {
    q: "Is this audio sticker maker free?",
    a: "Yes. Choose a video or paste a link, pick the moment, and send the code in our group. There is no account and nothing to install.",
  },
  {
    q: "How does the code work?",
    a: "When your sticker is ready the page shows a code that starts with PASTEANDSAVE. Send it in our WhatsApp group and our bot answers with the sticker. Each code works once, for one hour. If it has run out, make the sticker again for a new code.",
  },
  {
    q: "How many stickers can I make?",
    a: "Five WhatsApp stickers a day. Every sticker is a message from our WhatsApp number, and a number that sends too many gets blocked by WhatsApp, which would stop the group for everyone. Past five you still get your clip as an MP4, and you can make it into a sticker yourself in WhatsApp.",
  },
  {
    q: "How long can a WhatsApp sound sticker be?",
    a: "WhatsApp has not published a limit. This page makes clips from 1 to 10 seconds, and two to six seconds suits a sticker best.",
  },
  {
    q: "Why does my sound sticker play with no sound?",
    a: "Sound stickers start muted. Tap the speaker button on the sticker to hear it. If it still makes no sound, update WhatsApp, or the clip may have been silent, so try a moment where the sound is loud.",
  },
  {
    q: "Can I add my own voice to a sticker?",
    a: "Yes. Under Sound on this page, tap Your voice, then record yourself or choose an audio file. Make the sticker, send the code in our group, and the sticker you get back speaks in your voice. WhatsApp's own sticker editor can also add a voice note in its beta.",
  },
  {
    q: "Can I keep the original sound and add my voice too?",
    a: "Yes. After you add your voice, turn on Keep the clip's own sound quietly. Your voice stays clear and the original plays softly underneath. A clip with no sound simply gets your voice.",
  },
  {
    q: "Which audio files can I dub with?",
    a: "Most audio files work, including MP3, M4A, WAV, OGG, OPUS, AAC and AMR, up to 8 MB. Only the first 11 seconds are used. A video file also works, and its sound is taken.",
  },
  {
    q: "Which videos can I make a sticker from?",
    a: "Any video on your phone, or a link from TikTok, Instagram, Facebook, YouTube, X and the other sites PasteAndSave supports.",
  },
  {
    q: "Is my video kept after the sticker is made?",
    a: "No. Your video is deleted as soon as the sticker is made. The sticker itself waits on our server until our bot sends it, or for one hour if the code is never used, and is then deleted.",
  },
  {
    q: "Do I or the people I send it to need the beta?",
    a: "No beta is needed for a sticker from our group. People receiving it see a sticker with a speaker button. How it plays on older versions of WhatsApp can vary while the feature is new, so updating WhatsApp helps.",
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
