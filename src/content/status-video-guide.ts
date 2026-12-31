// The words on /whatsapp-status-video-compressor: the search snippet, the guide
// under the tool and its questions (December 2026). Kept as data so the tests
// can hold it to the site's writing rules.
//
// WhatsApp decides what it does with a video after it leaves this page, so
// nothing here may promise a sharp Status.

import type { GuideSection } from "./audio-sticker-guide";

export const STATUS_VIDEO_SLUG = "whatsapp-status-video-compressor";
export const STATUS_VIDEO_PATH = `/${STATUS_VIDEO_SLUG}`;

export const STATUS_VIDEO_META = {
  title: "WhatsApp Status Video Compressor: 1080p, Free",
  description:
    "Compress a video for WhatsApp Status before you share it. Pick 1080p or 720p and 30 or 60 second parts. Your video never leaves your device. Free.",
  keywords: [
    "whatsapp status video compressor",
    "compress video for whatsapp status",
    "whatsapp status blurry video",
    "whatsapp status hd video",
    "whatsapp video compressor",
    "split video for whatsapp status",
    "whatsapp status video size",
  ],
};

export const STATUS_VIDEO_HERO = {
  h1: "WhatsApp Status Video Compressor",
  tagline: "Get a video ready for WhatsApp Status before you share it. It is compressed on your own device and never uploaded.",
};

/** How to post the finished clip. Shown in the tool and used in the guide. */
export const STATUS_VIDEO_POST_STEPS: string[] = [
  "Send the clip to your own chat in WhatsApp, with HD switched on.",
  "Hold the message and tap Forward.",
  "Choose My status and send. Do not crop or trim it.",
];

export const STATUS_VIDEO_STEPS: { title: string; body: string }[] = [
  {
    title: "Choose a video",
    body: "Pick a video from your phone or computer. Nothing is uploaded. Your browser opens it right where it is.",
  },
  {
    title: "Pick quality and length",
    body: "1080p keeps the most detail. A long video is cut into parts of 30 or 60 seconds, ready to post one after another.",
  },
  {
    title: "Compress and share",
    body: "Tap Compress video and keep the page open. Then share each part to WhatsApp, or save it to your device.",
  },
];

export const STATUS_VIDEO_GUIDE: GuideSection[] = [
  {
    id: "why-blurry",
    heading: "Why WhatsApp Status videos look blurry",
    paragraphs: [
      "WhatsApp makes videos smaller before it posts them. A phone video is large, so WhatsApp squeezes it hard, and the result looks soft on other phones.",
      "This page does that work first, with more care. It gives WhatsApp a clip that is already small, so there is less reason to squeeze it again.",
    ],
  },
  {
    id: "post-it",
    heading: "How to post the clip",
    paragraphs: ["How you post matters as much as the file. Saving, cropping or trimming the clip in WhatsApp can make it compress the clip again."],
    steps: STATUS_VIDEO_POST_STEPS,
  },
  {
    id: "what-you-get",
    heading: "What you get",
    paragraphs: [],
    points: [
      "1080p clips are 1152 by 1920 pixels. 720p clips are 720 by 1280.",
      "Every clip is an MP4 at 30 frames a second and under 16 MB.",
      "An ordinary upright video loses a thin strip at the top and bottom in 1080p. A wide video keeps its whole picture, with black above and below.",
      "HDR video is turned into normal colour, so it does not look washed out on other phones.",
      "The place where the video was filmed is left out of the new file.",
    ],
  },
  {
    id: "limits",
    heading: "What it cannot do",
    paragraphs: [
      "WhatsApp has the last word. It can still compress a clip again, and it does not treat every phone the same way. Post one short part first and look at it from another phone.",
      "It cannot add detail either. A video that is already blurry stays blurry.",
    ],
  },
];

export const STATUS_VIDEO_FAQS: { q: string; a: string }[] = [
  {
    q: "Is my video uploaded?",
    a: "No. Your browser compresses the video on your own device. It is never sent to our server.",
  },
  {
    q: "Will my WhatsApp Status be perfectly sharp?",
    a: "We cannot promise that. The clip is made to suit WhatsApp, but WhatsApp decides whether to compress it again, and that differs between phones. Test one short part first.",
  },
  {
    q: "Should I choose 30 or 60 seconds?",
    a: "30 seconds looks better. Every part has to stay under 16 MB, so a 60 second part gets about half as much data for each second.",
  },
  {
    q: "Should I choose 1080p or 720p?",
    a: "Start with 1080p. Choose 720p if your phone is older or slow, or if the video was filmed in low quality.",
  },
  {
    q: "How long can the video be?",
    a: "The first 5 minutes are used. Trim a longer video in your gallery app first, so the part you want is at the start.",
  },
  {
    q: "Which browsers work?",
    a: "Use a new version of Chrome, Edge or Safari. If the page opened inside another app, open it in your real browser. An old phone may not be able to make video in the browser at all.",
  },
  {
    q: "Why does it take so long?",
    a: "Your own device does all the work, so an older phone needs more time. Keep the page open and the screen on until it finishes.",
  },
];
