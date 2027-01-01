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
    "Compress a video for WhatsApp Status before you share it. Pick 1080p or 720p and 60 or 30 second parts. Your own device does the work. Free.",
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
  tagline: "Get a video ready for WhatsApp Status before you share it. It is compressed on your own device.",
};

/** How to post the finished clip. Shown in the tool and used in the guide. */
export const STATUS_VIDEO_POST_STEPS: string[] = [
  "Send the clip to your own chat in WhatsApp, with HD switched on.",
  "Hold the message and tap Forward.",
  "Choose My status and send. Do not crop or trim it.",
];

/** The same when our WhatsApp number sends the clip. Shown in the tool while that works. */
export const STATUS_VIDEO_WHATSAPP_STEPS: string[] = [
  "Tap Get it on WhatsApp, then open the chat and send the code that is already typed. The whole video comes back in the chat.",
  "Hold the video we sent you and tap Forward. With several parts, hold the first, tap the others and forward them together.",
  "Choose My status and send. Do not crop or trim anything.",
];

/** WhatsApp's own setting. It matters for every way of posting. */
export const STATUS_VIDEO_HD_SETTING =
  "First time only: in WhatsApp open Settings, then Storage and data, and set Media upload quality to HD.";

export const STATUS_VIDEO_STEPS: { title: string; body: string }[] = [
  {
    title: "Choose a video",
    body: "Pick a video from your phone or computer. Your browser opens it right where it is, without uploading it.",
  },
  {
    title: "Pick quality and length",
    body: "1080p suits most videos. A long video is cut into parts of 60 or 30 seconds, ready to post one after another.",
  },
  {
    title: "Compress and post",
    body: "Tap Compress video and keep the page open. Then get every part on WhatsApp with one code, or save them to your device.",
  },
];

export const STATUS_VIDEO_GUIDE: GuideSection[] = [
  {
    id: "why-blurry",
    heading: "Why WhatsApp Status videos look blurry",
    paragraphs: [
      "WhatsApp makes videos smaller before it posts them. A phone video is large, so WhatsApp squeezes it hard, and the result looks soft on other phones.",
      "This page makes the clip first, with much more care. Then our WhatsApp number sends it to you. You forward a video that is already on WhatsApp instead of uploading a new one, so there is less reason to squeeze it again.",
    ],
  },
  {
    id: "detail",
    heading: "How we keep the detail",
    paragraphs: ["Small things like hair, grass and text go first when a video is compressed. This is what we do about it."],
    points: [
      "The picture is never cropped or stretched. In 1080p and Highest, an ordinary upright phone video keeps every pixel in its own place.",
      "Light and colour stay in the form that phone videos use. Turning them into screen colours and back would lose a little each time.",
      "The clip gets much more data than WhatsApp normally gives a video. That is where most of the detail comes from.",
      "The first picture gets extra work, because a compressed video usually starts soft.",
      "A light sharpening makes up for what compression takes away.",
    ],
  },
  {
    id: "post-it",
    heading: "How to post the clip",
    paragraphs: ["How you post matters as much as the file. Saving, cropping or trimming the clip in WhatsApp can make it compress the clip again.", STATUS_VIDEO_HD_SETTING],
    steps: STATUS_VIDEO_POST_STEPS,
  },
  {
    id: "on-whatsapp",
    heading: "Get the clip on WhatsApp",
    paragraphs: [
      "When you share a video from your phone, WhatsApp can compress it before it is even sent. So the page can also send you the finished video from our own WhatsApp number, and you only have to forward it. One code brings all parts. The button shows up when that number is online.",
      "You can write a caption before you tap the button. It arrives with the video, or with the first part when there are several.",
      "If a forwarded clip still looks blurry, save the one we sent you. Send it to your own chat from your gallery with HD switched on, then forward that copy.",
    ],
    steps: STATUS_VIDEO_WHATSAPP_STEPS,
  },
  {
    id: "what-you-get",
    heading: "What you get",
    paragraphs: [],
    points: [
      "1080p clips are 1152 by 1920 pixels. Highest is 1080 by 1920 for an upright video, and 720p is 720 by 1280.",
      "Every clip is an MP4 and under 50 MB. Half a minute is about 47 MB in Highest, 34 MB in 1080p and 12 MB in 720p.",
      "The whole picture is kept. An ordinary upright video gets a thin black strip on the left and right in 1080p, and none in Highest. A wide video has black above and below.",
      "A video with up to 30 frames a second keeps its own speed. A faster one comes down to 30 or 25.",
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
    a: "Not to compress it. Your browser does that on your own device. Only when you tap Get it on WhatsApp is that finished clip sent to our server, and it is deleted there once it is delivered, or after about an hour if you never send the code.",
  },
  {
    q: "What does your WhatsApp number see?",
    a: "Your phone number and the clip, the same as anyone you chat with. It is a private chat, so other visitors do not see them, but the chat stays on our WhatsApp too. If you do not want that, use Save. It is an ordinary number, not an official WhatsApp service, so it can be offline at times.",
  },
  {
    q: "How many clips can I get on WhatsApp?",
    a: "20 a day. One code brings all parts of a video. It works once and for one hour. Saving clips from the page has no such limit.",
  },
  {
    q: "Can I add a caption?",
    a: "Yes. Write it before you tap Get it on WhatsApp and it arrives under the video. With several parts it comes with the first one.",
  },
  {
    q: "Will my WhatsApp Status be perfectly sharp?",
    a: "We cannot promise that. In our own test on one phone in January 2027, all five clips reached the viewer exactly as we made them. But WhatsApp decides whether to compress a clip again, and that differs between phones. Test one short part first.",
  },
  {
    q: "Should I choose 30 or 60 seconds?",
    a: "60 seconds for most videos, because you have half as many parts to post. Every part has the same size limit though. In 1080p and Highest, a 30 second part has room for a little more detail.",
  },
  {
    q: "Which quality should I choose?",
    a: "Start with 1080p. Highest has the most detail and leaves no strips at the sides, but its files are large for you and for the people who watch. Some phones also make it smaller when you forward it. If yours does, go back to 1080p. Choose 720p if your phone is older or slow, if the video was filmed in low quality, or to save mobile data.",
  },
  {
    q: "My video is sharp, so why is the clip soft?",
    a: "Look at the video you chose. One that came through WhatsApp or another app is often a small copy, and the page tells you when it is. Choose the original from your camera.",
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
