// Copy for the per-platform landing pages. Written to read like a person
// wrote it: short sentences, no em dashes, no stacked "no X, no Y, no Z"
// constructions. Keep it that way when editing.
//
// Title/description length targets (checked by the SEO crawler in
// src/lib/seo-crawler.ts): titles 30-62 chars, descriptions 110-165 chars.

export type Faq = { q: string; a: string };

export type ToolPage = {
  slug: string;
  /** Short name used in nav/footer links */
  navLabel: string;
  /** <title>, complete, no template applied */
  title: string;
  description: string;
  keywords: string[];
  h1: string;
  tagline: string;
  /**
   * A direct answer to the question the page is for, in about fifty words,
   * placed right under the paste box.
   *
   * Half of this site's visitors now arrive from ChatGPT, and an assistant
   * quotes whichever page answers the question plainly and early. Every word
   * here has to be true of what the tool actually does, because a claim that
   * is repeated by an assistant and then not met is worse than no mention.
   * Translated pages carry their own answer in src/i18n (ToolCopy.answer), or
   * show none: they never borrow this English one.
   */
  answer?: string;
  placeholder: string;
  badge: { label: string; color: string };
  features: { title: string; body: string }[];
  stepsHeading: string;
  steps: { title: string; body: string }[];
  deviceNote: string;
  faqs: Faq[];
};

export const TOOL_PAGES: ToolPage[] = [
  {
    slug: "tiktok-video-downloader",
    navLabel: "TikTok",
    title: "TikTok Video Downloader: Save Videos Without Watermark",
    description:
      "Free TikTok video downloader without watermark. Paste a link and save TikTok videos in HD MP4, or convert TikTok to MP3. No login, no app, no registration.",
    keywords: [
      "tiktok video downloader",
      "tiktok downloader",
      "download tiktok video",
      "tiktok downloader without watermark",
      "download tiktok video without watermark",
      "tiktok no watermark",
      "save tiktok video",
      "tiktok mp3 downloader",
      "tiktok audio downloader",
      "tiktok video download hd",
    ],
    h1: "TikTok Video Downloader",
    tagline:
      "Save any public TikTok video in HD with no watermark on the file. It runs in your browser and you never sign in.",
    answer:
      "Paste a TikTok link here and the video saves as a normal MP4 with no watermark on it. You can take just the sound instead, saved as an MP3. It runs in your browser on a phone or a computer, so there is nothing to install, and you never make an account.",
    placeholder: "Paste a TikTok video link here",
    badge: { label: "TikTok", color: "from-neutral-800 to-neutral-950" },
    features: [
      {
        title: "No watermark",
        body: "The saved video is clean. You will not see the TikTok logo or the username overlay on the file.",
      },
      {
        title: "HD MP4 quality",
        body: "You get the best quality TikTok offers for that video, saved as a normal MP4.",
      },
      {
        title: "TikTok to MP3",
        body: "If you only need the sound, download the audio track as an MP3 instead.",
      },
      {
        title: "Free to use",
        body: "There are no limits and no account. Open the page, paste the link and download.",
      },
    ],
    stepsHeading: "How to download a TikTok video",
    steps: [
      {
        title: "Copy the link",
        body: "Open TikTok, tap Share on the video, then tap Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Come back to this page, paste the link in the box and press Download.",
      },
      {
        title: "Save the file",
        body: "Pick MP4 or MP3. The file lands in your downloads folder.",
      },
    ],
    deviceNote:
      "The downloader runs in the browser, so it works the same on iPhone, Android, Windows and Mac. There is nothing to install.",
    faqs: [
      {
        q: "How do I download a TikTok video without the watermark?",
        a: "Copy the video link from the TikTok app under Share, then Copy Link. Paste it in the box above and choose an MP4 option. The saved file has no TikTok watermark.",
      },
      {
        q: "Is this TikTok downloader free?",
        a: "It is free with no download limits. You do not need an account or an app.",
      },
      {
        q: "Can I download TikTok videos on iPhone?",
        a: "Open this page in Safari, paste the link and download. The video goes to the Files app on iOS 13 and newer. From there you can move it to Photos.",
      },
      {
        q: "Can I convert TikTok to MP3?",
        a: "After you paste a link, open the Audio tab and pick an MP3 option. Only the audio track downloads, saved as an MP3 file.",
      },
      {
        q: "Can I download private TikTok videos?",
        a: "No. The tool sees the same content as a logged out browser, so only public videos work.",
      },
      {
        q: "Where are downloaded TikTok videos saved?",
        a: "In your browser's normal download location. That is the Downloads folder on PC and Android, or the Files app on iPhone.",
      },
      {
        q: "Do I need to install an app or extension?",
        a: "No. The whole tool works inside your web browser on any device.",
      },
    ],
  },
  {
    slug: "tiktok-mp3-downloader",
    navLabel: "TikTok MP3",
    title: "TikTok MP3 Downloader: Save TikTok Sounds as MP3",
    description:
      "Download the sound of any public TikTok as an MP3, free. Paste the video link, open the Audio tab and keep the song or voice on your phone or computer.",
    keywords: [
      "tiktok mp3 downloader",
      "tiktok to mp3",
      "tiktok mp3 download",
      "tiktok audio download",
      "download tiktok sound",
      "tiktok sound to mp3",
      "tiktok audio downloader",
    ],
    h1: "TikTok MP3 Downloader",
    tagline:
      "Keep the song, sound or voice from any public TikTok as an MP3 file. Paste the link and save it in your browser.",
    answer:
      "Paste a TikTok video link here, then open the Audio tab and pick MP3 to keep only the sound. M4A keeps TikTok's original audio without converting it. Photo slideshows with music work too. It runs in your browser on a phone or a computer, with nothing to install and no account.",
    placeholder: "Paste a TikTok video link here",
    badge: { label: "MP3", color: "from-emerald-500 to-teal-500" },
    features: [
      {
        title: "Just the sound",
        body: "Only the audio track downloads, so the file is small and plays in any music app.",
      },
      {
        title: "MP3 or M4A",
        body: "MP3 plays on everything. M4A keeps TikTok's original sound without converting it.",
      },
      {
        title: "Slideshows too",
        body: "Photo slideshows with music work the same way. Paste the slideshow link and save its sound.",
      },
      {
        title: "Free to use",
        body: "There are no limits and no account. Open the page, paste the link and save.",
      },
    ],
    stepsHeading: "How to download a TikTok sound as MP3",
    steps: [
      {
        title: "Copy the video link",
        body: "In TikTok, tap Share on a video that uses the sound, then Copy link.",
      },
      {
        title: "Paste it here",
        body: "Paste the link in the box above and press Download.",
      },
      {
        title: "Open the Audio tab",
        body: "Pick an MP3 option or M4A, and only the sound saves to your device.",
      },
    ],
    deviceNote:
      "It runs in the browser, so it works on iPhone, Android, Windows and Mac. On iPhone the file goes to the Files app, in Downloads.",
    faqs: [
      {
        q: "How do I download a TikTok sound as MP3?",
        a: "Copy the link of a video that uses the sound, paste it above and press Download. Then open the Audio tab and pick an MP3 option. Only the audio saves to your device.",
      },
      {
        q: "Which link should I paste?",
        a: "The link of a video that uses the sound. Open the video, tap Share, then Copy link, and paste it above. You get that video's audio, music and voices included.",
      },
      {
        q: "Which MP3 quality should I pick?",
        a: "TikTok stores its sound at a modest bitrate, so 256kbps already keeps everything there is and 320kbps only makes the file bigger. M4A keeps the original sound exactly.",
      },
      {
        q: "Can I use a TikTok sound as my ringtone?",
        a: "Yes, on your own phone. Save it as MP3 or M4A, then add it as a ringtone in Settings on Android, or use Use as Ringtone in the Files app on an iPhone with iOS 26 or newer.",
      },
      {
        q: "Can I download sounds from private accounts?",
        a: "No. The tool sees the same content as a logged out browser, so only public videos work.",
      },
    ],
  },
  {
    slug: "instagram-video-downloader",
    navLabel: "Instagram",
    title: "Instagram Video Downloader: Save Reels, Stories, Photos HD",
    description:
      "Download Instagram videos, Reels, Stories, photos and audio in HD. Free online Instagram downloader that works on iPhone, Android and PC. No login needed.",
    keywords: [
      "instagram video downloader",
      "download instagram video",
      "instagram reels download",
      "instagram story downloader",
      "instagram photo downloader",
      "instagram audio downloader",
      "instagram reels to mp3",
      "save instagram video",
      "ig video download",
    ],
    h1: "Instagram Video Downloader",
    tagline:
      "Save Instagram videos, Reels, Stories and photos in HD. You never sign in and there is nothing to install.",
    answer:
      "Paste a link to a public Instagram video, Reel or photo and it saves straight to your device, as an MP4 or a JPG. The audio can be taken on its own as an MP3. Private accounts will not work, because a post has to be public for the file to be read.",
    placeholder: "Paste an Instagram video, Reel or post link here",
    badge: { label: "Instagram", color: "from-pink-500 to-orange-400" },
    features: [
      {
        title: "Reels, videos and photos",
        body: "One tool covers Instagram Reels, feed videos, photo posts and public Stories.",
      },
      {
        title: "Full HD quality",
        body: "Files download in the highest resolution Instagram serves, up to 1080p.",
      },
      {
        title: "No login needed",
        body: "You never enter your Instagram account. The tool only reaches public content.",
      },
      {
        title: "MP3 audio option",
        body: "You can pull just the audio from any Reel as an MP3. Useful for original sounds.",
      },
    ],
    stepsHeading: "How to download an Instagram video",
    steps: [
      {
        title: "Copy the link",
        body: "Tap the three dots menu or the Share icon on the post or Reel, then choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Pick a quality",
        body: "Choose a resolution and the MP4 saves to your device. MP3 is there too if you want audio only.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any modern browser. No app, no extension and no Instagram login.",
    faqs: [
      {
        q: "How do I download an Instagram Reel?",
        a: "Copy the Reel's link from the Share menu, paste it in the box above and choose an MP4 quality. The Reel saves as a normal video file.",
      },
      {
        q: "Do Instagram Reels have a watermark?",
        a: "Instagram does not add a watermark to Reels, and this tool never adds one either. The file downloads exactly as Instagram serves it.",
      },
      {
        q: "Can I download Instagram Stories?",
        a: "Public Stories work while they are live. Paste the story link the same way. Stories from private accounts are not reachable.",
      },
      {
        q: "Does this work without logging in to Instagram?",
        a: "Yes. You never sign in. The tool only sees content that is publicly visible.",
      },
      {
        q: "Can I download Instagram photos too?",
        a: "Paste a photo post link and you get the image in full resolution.",
      },
      {
        q: "Can I extract just the audio from a Reel?",
        a: "Yes. After pasting the link, open the Audio tab and pick MP3 to get only the sound track.",
      },
      {
        q: "Can I save Instagram videos on iPhone?",
        a: "Yes. Use Safari, paste the link and download. The file arrives in the Files app and you can move it to Photos afterwards.",
      },
      {
        q: "Why does a private post fail?",
        a: "The downloader sees Instagram like a logged out visitor. Private and follower-only content is out of reach by design.",
      },
    ],
  },
  {
    slug: "instagram-reels-downloader",
    navLabel: "Reels",
    title: "Instagram Reels Downloader: Save Reels as HD MP4 Free",
    description:
      "Download Instagram Reels as HD MP4 files for free, or convert Reels to MP3. Paste the Reel link and save it to your phone or computer. No login required.",
    keywords: [
      "instagram reels downloader",
      "instagram reel download",
      "download reels",
      "reels video download",
      "save instagram reels",
      "reels to mp4",
      "reels to mp3",
      "instagram reels to mp3",
      "download instagram reels without watermark",
    ],
    h1: "Instagram Reels Downloader",
    tagline:
      "Save Instagram Reels as HD MP4 files. Paste the link and the download is ready in under a minute.",
    answer:
      "Paste the link to a public Reel and it saves as an MP4 in the quality Instagram holds for it, with the sound included. You can also take the audio on its own as an MP3. It works the same on iPhone, Android and a computer, with no app and no login.",
    placeholder: "Paste an Instagram Reel link here",
    badge: { label: "Reels", color: "from-fuchsia-500 to-pink-500" },
    features: [
      {
        title: "HD MP4 Reels",
        body: "Reels save in their original quality as standard MP4 files that play anywhere.",
      },
      {
        title: "Audio as MP3",
        body: "You can grab the sound from any Reel as a separate MP3 file.",
      },
      {
        title: "Quick lookup",
        body: "Paste the link and the quality options appear in under a minute.",
      },
      {
        title: "Nothing to install",
        body: "The tool is browser based. It works on iPhone, Android and desktop without an app or login.",
      },
    ],
    stepsHeading: "How to save a Reel",
    steps: [
      {
        title: "Copy the Reel link",
        body: "In Instagram, tap the Share icon on the Reel and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the MP4",
        body: "Pick a quality and the Reel downloads to your device.",
      },
    ],
    deviceNote:
      "Reels download on iOS, Android, Windows and Mac. Everything happens in the browser.",
    faqs: [
      {
        q: "How do I save an Instagram Reel to my phone?",
        a: "Copy the Reel link from the Share menu, paste it above and choose MP4. The file goes to your downloads, and from there you can move it to your gallery or Photos app.",
      },
      {
        q: "Do downloaded Reels have a watermark?",
        a: "The file saves exactly as Instagram serves it. This tool never adds a watermark or logo of its own.",
      },
      {
        q: "Can I download just the audio from a Reel?",
        a: "Yes. After you paste the link, open the Audio tab and pick an MP3 option.",
      },
      {
        q: "Can I download Reels from private accounts?",
        a: "No. Only Reels that are publicly visible will work.",
      },
      {
        q: "Is this Reels downloader free?",
        a: "It is free, with no limits and no signup.",
      },
      {
        q: "What quality do Reels download in?",
        a: "The highest quality Instagram provides for that Reel. In most cases that is 1080p.",
      },
    ],
  },
  {
    slug: "facebook-video-downloader",
    navLabel: "Facebook",
    title: "Facebook Video Downloader: Download FB Videos in HD",
    description:
      "Free Facebook video downloader online. Save Facebook videos, Reels, Stories and Watch clips as HD 1080p MP4 files. Works on iPhone, Android and PC.",
    keywords: [
      "facebook video downloader",
      "download facebook video",
      "fb video download",
      "facebook video download online",
      "facebook video downloader hd",
      "facebook reels download",
      "facebook story downloader",
      "save facebook video",
      "fb downloader",
    ],
    h1: "Facebook Video Downloader",
    tagline:
      "Download Facebook videos and Reels in HD up to 1080p. Free, fast and it runs in your browser.",
    answer:
      "Paste a public Facebook video link and every quality Facebook holds for it is listed, so you can pick HD or a smaller file. Reels and Watch videos work the same way, and so do share links that open a viewer page. You never sign in and nothing is installed.",
    placeholder: "Paste a Facebook video or Reel link here",
    badge: { label: "Facebook", color: "from-blue-600 to-blue-500" },
    features: [
      {
        title: "HD 1080p quality",
        body: "Save Facebook videos in the best quality available, up to full HD 1080p.",
      },
      {
        title: "Videos, Reels and Watch",
        body: "Feed videos, Facebook Reels and Facebook Watch links all work, including short fb.watch links.",
      },
      {
        title: "MP4 and MP3",
        body: "Download the video as an MP4 file, or take just the audio track as an MP3.",
      },
      {
        title: "No login required",
        body: "Public videos download anonymously. You never enter your Facebook account.",
      },
    ],
    stepsHeading: "How to download a Facebook video",
    steps: [
      {
        title: "Copy the video link",
        body: "On the Facebook video, tap Share and then Copy Link. Short fb.watch links work too.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Choose a quality",
        body: "Pick HD or a smaller file and the MP4 saves to your device.",
      },
    ],
    deviceNote:
      "Use it on iPhone, Android, Windows or Mac. There is no software to install and no account to create.",
    faqs: [
      {
        q: "How do I download a Facebook video in HD?",
        a: "Paste the video link above and pick the highest resolution MP4 in the list. For most videos that is 720p or 1080p.",
      },
      {
        q: "Do fb.watch links work?",
        a: "Yes. Short fb.watch links and full facebook.com links are both fine.",
      },
      {
        q: "Can I download Facebook Stories?",
        a: "Public Stories work while they are live, the same way as a normal video link. Stories from private accounts are not reachable.",
      },
      {
        q: "Can I download videos from private groups or friends-only posts?",
        a: "No. This tool works like a logged-out browser, so it can only reach videos that are set to public. It cannot tell who owns a video, only whether the link is publicly viewable.",
      },
      {
        q: "How do I download my own private Facebook videos?",
        a: "Use Facebook's own export tool instead: Settings, then Your Information, then Download Your Information. It gives you everything you have posted, at any privacy level, straight from Facebook. No third-party site should ever ask for your Facebook login to do this.",
      },
      {
        q: "Can I download Facebook Reels?",
        a: "Yes. Paste the Reel link the same way you would a normal video.",
      },
      {
        q: "Why do some HD options say no audio?",
        a: "Facebook sometimes stores its best video track and the audio separately. Pick an option marked with audio, or the tool merges the two when it can.",
      },
      {
        q: "Is this Facebook downloader free?",
        a: "Yes. There is no registration and no download cap.",
      },
      {
        q: "Does it work on iPhone?",
        a: "It does. Open this page in Safari, paste the link and save. The file lands in the Files app.",
      },
    ],
  },
  {
    slug: "facebook-reels-downloader",
    navLabel: "FB Reels",
    title: "Facebook Reels Downloader: Save Reels in HD Free",
    description:
      "Download Facebook Reels in HD MP4 for free. Paste the Reel link and save it straight to your phone or computer. No login, no watermark, no app needed.",
    keywords: [
      "facebook reels downloader",
      "download facebook reels",
      "facebook reel to mp4",
      "save facebook reels",
      "facebook reels download hd",
    ],
    h1: "Facebook Reels Downloader",
    tagline:
      "Save Facebook Reels as HD MP4 files. Paste the link and the download is ready in under a minute.",
    placeholder: "Paste a Facebook Reel link here",
    badge: { label: "FB Reels", color: "from-blue-500 to-indigo-500" },
    features: [
      {
        title: "HD MP4 Reels",
        body: "Facebook Reels save in their original quality as a normal MP4 file.",
      },
      {
        title: "Audio as MP3",
        body: "Pull just the sound from a Reel as an MP3 if that is all you need.",
      },
      {
        title: "No login needed",
        body: "Public Reels download without signing in to Facebook.",
      },
      {
        title: "Free and fast",
        body: "No account, no signup, and the file is ready in under a minute.",
      },
    ],
    stepsHeading: "How to download a Facebook Reel",
    steps: [
      {
        title: "Copy the Reel link",
        body: "Tap Share on the Reel and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the MP4",
        body: "Pick a quality and the Reel downloads to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser. Nothing to install.",
    faqs: [
      {
        q: "How do I download a Facebook Reel?",
        a: "Copy the Reel's link from the Share menu, paste it above and pick an MP4 quality. The file saves to your device.",
      },
      {
        q: "Is there a watermark on the downloaded file?",
        a: "No. The Reel saves exactly as Facebook serves it, with no watermark added.",
      },
      {
        q: "Can I get just the audio from a Reel?",
        a: "Yes. After pasting the link, open the Audio tab and pick an MP3 option.",
      },
      {
        q: "Can I download Reels from private profiles?",
        a: "No. Only Reels that are publicly visible will work.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no signup and no limits.",
      },
    ],
  },
  {
    slug: "youtube-video-downloader",
    navLabel: "YouTube",
    title: "YouTube Video Downloader: Save Videos as HD MP4",
    description:
      "Free YouTube video downloader online. Save YouTube videos and Shorts as HD MP4 with a full list of quality options. No registration, no software.",
    keywords: [
      "youtube video downloader",
      "download youtube video",
      "youtube downloader online",
      "youtube downloader hd",
      "youtube to mp4",
      "youtube mp4 downloader",
      "save youtube video",
      "download youtube shorts",
      "youtube playlist downloader",
    ],
    h1: "YouTube Video Downloader",
    tagline:
      "Save YouTube videos and Shorts as MP4 files. Every available quality is listed so you can pick the size you want.",
    answer:
      "Paste a YouTube link and every quality the video has is listed, from small files up to 1080p and 4K where the uploader provided it. Pick one and it saves as an MP4. For sound on its own, choose MP3. Shorts work the same way. No account and no software.",
    placeholder: "Paste a YouTube video or Shorts link here",
    badge: { label: "YouTube", color: "from-red-600 to-red-500" },
    features: [
      {
        title: "Every quality listed",
        body: "See all the resolutions available for the video and choose the one you want to keep.",
      },
      {
        title: "Shorts supported",
        body: "YouTube Shorts links download the same way as normal videos.",
      },
      {
        title: "MP4 and MP3",
        body: "Save the full video as an MP4, or take only the audio as an MP3.",
      },
      {
        title: "No software needed",
        body: "The downloader runs in your browser on phones, tablets and computers.",
      },
    ],
    stepsHeading: "How to download a YouTube video",
    steps: [
      {
        title: "Copy the link",
        body: "Use Share and then Copy Link on the video or Short. Plain youtu.be links work as well.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Pick a resolution",
        body: "Choose from the quality list and the file saves to your device.",
      },
    ],
    deviceNote:
      "Works on Android, iPhone, Windows, Mac and Linux. Nothing gets installed.",
    faqs: [
      {
        q: "How do I download a YouTube video as MP4?",
        a: "Paste the video link above and wait for the quality list. Pick an MP4 option and the file downloads right away.",
      },
      {
        q: "Can I download YouTube Shorts?",
        a: "Yes. A Shorts link behaves exactly like a regular video link here.",
      },
      {
        q: "Why do some qualities say no audio?",
        a: "YouTube stores its highest resolutions as video-only streams. Options marked with audio are ready to watch. The video-only files suit editing work.",
      },
      {
        q: "Can I download a whole playlist?",
        a: "Yes. Paste a playlist link and the tool lists its videos so you can download any of them without copying each link. Large playlists are shown up to a set limit.",
      },
      {
        q: "Can I download age restricted or private videos?",
        a: "No. Only videos you could watch in a browser without signing in will work.",
      },
      {
        q: "Is there a length or size limit?",
        a: "There is no set limit. Long videos take more time to process, that is all.",
      },
      {
        q: "Is downloading YouTube videos allowed?",
        a: "Download only what you have rights to. That covers your own uploads, Creative Commons material and videos where the owner gave permission. What you do with the tool is your responsibility.",
      },
    ],
  },
  {
    slug: "youtube-shorts-downloader",
    navLabel: "YouTube Shorts",
    title: "YouTube Shorts Downloader: Save Shorts as MP4 or MP3",
    description:
      "Download YouTube Shorts as HD MP4 or MP3, free. Paste the Shorts link and save it to your phone's gallery or your computer, with nothing to install.",
    keywords: [
      "youtube shorts downloader",
      "download youtube shorts",
      "youtube shorts download",
      "save youtube shorts",
      "youtube shorts to mp4",
      "youtube shorts to mp3",
      "shorts downloader",
    ],
    h1: "YouTube Shorts Downloader",
    tagline:
      "Save any public YouTube Short as an HD MP4 with sound, or keep just the audio as an MP3. Right in your browser.",
    answer:
      "Paste a YouTube Shorts link here and the Short saves as a normal MP4 with its sound, in the best quality YouTube keeps, often 1080p. For the sound alone, open the Audio tab and pick MP3. It runs in your browser on a phone or a computer, with nothing to install and no account.",
    placeholder: "Paste a YouTube Shorts link here",
    badge: { label: "Shorts", color: "from-red-600 to-red-500" },
    features: [
      {
        title: "Made for Shorts links",
        body: "Paste the youtube.com/shorts link exactly as the Share button gives it. Normal video links work too.",
      },
      {
        title: "HD with sound",
        body: "The picture and the sound are joined into one MP4, in the best quality YouTube keeps for that Short.",
      },
      {
        title: "Shorts to MP3",
        body: "If it is the song or the voice you want, open the Audio tab and save just the sound.",
      },
      {
        title: "Free to use",
        body: "There are no limits and no account. Open the page, paste the link and save.",
      },
    ],
    stepsHeading: "How to download a YouTube Short",
    steps: [
      {
        title: "Copy the link",
        body: "Under the Short, tap Share, then Copy link.",
      },
      {
        title: "Paste it here",
        body: "Paste the link in the box above and press Download.",
      },
      {
        title: "Save the file",
        body: "Pick an MP4 quality, or open the Audio tab for an MP3.",
      },
    ],
    deviceNote:
      "It runs in the browser, so it works on iPhone, Android, Windows and Mac. On iPhone the file goes to the Files app first; open it and tap Save Video to put it in Photos.",
    faqs: [
      {
        q: "How do I download a YouTube Short?",
        a: "Tap Share under the Short, then Copy link. Paste the link in the box above, press Download and pick a quality. The MP4 saves to your phone or computer.",
      },
      {
        q: "Can I save Shorts to my gallery?",
        a: "Yes. On Android the file shows up in your gallery on its own. On iPhone it goes to the Files app; open it, tap Share and choose Save Video to move it into Photos.",
      },
      {
        q: "Do downloaded Shorts have sound?",
        a: "Yes. The picture and the sound are joined into one MP4 before the download starts, so the file plays with sound.",
      },
      {
        q: "Can I convert a Short to MP3?",
        a: "Yes. After the Short is looked up, open the Audio tab and pick an MP3 option instead of a video quality. Only the audio downloads.",
      },
      {
        q: "Can I download private or members only Shorts?",
        a: "No. The downloader sees what a logged out visitor sees, so only public Shorts can be saved.",
      },
    ],
  },
  {
    slug: "youtube-to-mp3",
    navLabel: "YouTube MP3",
    title: "YouTube to MP3 Converter: Free High Quality Downloads",
    description:
      "Convert YouTube to MP3 free online. Paste the link and download the audio at up to 320kbps in under a minute. No registration and no software to install.",
    keywords: [
      "youtube to mp3",
      "youtube to mp3 converter",
      "youtube mp3 downloader",
      "youtube audio download",
      "convert youtube video to mp3",
      "yt to mp3",
      "youtube to mp3 320kbps",
      "youtube to mp4",
    ],
    h1: "YouTube to MP3 Converter",
    tagline:
      "Turn a YouTube video into a high quality MP3. Paste the link, press one button and the audio downloads.",
    placeholder: "Paste a YouTube link to convert to MP3",
    badge: { label: "MP3", color: "from-emerald-500 to-teal-500" },
    features: [
      {
        title: "Best available bitrate",
        body: "The converter takes YouTube's best audio stream and encodes the MP3 at the highest quality setting, up to 320kbps.",
      },
      {
        title: "A few taps",
        body: "Paste the link, open the Audio tab and pick a bitrate. The converted file downloads when it is ready.",
      },
      {
        title: "Music, podcasts and Shorts",
        body: "Music videos, lectures, podcasts and Shorts all convert the same way.",
      },
      {
        title: "Free to use",
        body: "No signup and no daily caps. The audio comes out clean, without any added sounds or tags.",
      },
    ],
    stepsHeading: "How to convert YouTube to MP3",
    steps: [
      {
        title: "Copy the link",
        body: "Use Share and then Copy Link on any video or Short.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box and press Download to look the video up.",
      },
      {
        title: "Pick MP3 in the Audio tab",
        body: "The audio converts to MP3 and downloads to your device once it finishes.",
      },
    ],
    deviceNote:
      "Conversion happens on the server, so it works from any browser on iPhone, Android, PC and Mac.",
    faqs: [
      {
        q: "How do I convert a YouTube video to MP3?",
        a: "Paste the video link above, then open the Audio tab and pick an MP3 bitrate. The conversion runs on its own and the MP3 downloads when it is done.",
      },
      {
        q: "What audio quality do I get?",
        a: "The tool takes the best audio stream YouTube has for that video and encodes it at up to 320kbps MP3.",
      },
      {
        q: "Is there a video length limit?",
        a: "No fixed limit. A long video takes more time to convert, that is all.",
      },
      {
        q: "Can I convert a playlist to MP3?",
        a: "Paste a playlist link and the tool lists its videos, then convert any of them to MP3 without copying each link one by one.",
      },
      {
        q: "Is YouTube to MP3 conversion legal?",
        a: "That depends on the content and on your local law. Convert only audio you have rights to, such as your own material, Creative Commons work, or content where the owner agreed.",
      },
      {
        q: "Do I need to install a converter app?",
        a: "No. The whole process runs online in the browser.",
      },
    ],
  },
  {
    slug: "video-to-mp3-converter",
    navLabel: "MP3 Converter",
    title: "Video to MP3 Converter: Free Online MP3 Downloader",
    description:
      "Free online MP3 downloader. Paste a link from any supported site and convert video to MP3 at up to 320kbps. Free, no registration, no ads on the file.",
    keywords: [
      "free mp3 downloader",
      "mp3 downloader online",
      "online mp3 downloader",
      "free online mp3 downloader",
      "video to mp3 converter",
      "online video to mp3 converter",
      "link to mp3 converter",
      "url to mp3 converter",
      "convert link to mp3",
      "audio downloader online",
      "mp3 converter online",
      "mp3 downloader 320kbps",
      "high quality mp3 downloader",
      "unlimited mp3 downloader",
      "mp3 downloader without registration",
      "mp3 downloader no ads",
    ],
    h1: "Video to MP3 Converter",
    tagline:
      "Paste any video link and get back a clean MP3. Works with TikTok, Instagram, Facebook, YouTube and hundreds of other sites.",
    placeholder: "Paste any video link to convert to MP3",
    badge: { label: "MP3", color: "from-green-500 to-emerald-500" },
    features: [
      {
        title: "Any supported site",
        body: "This is not limited to one platform. Paste a link from TikTok, Instagram, Facebook, YouTube, SoundCloud or any of the 1,000+ sites this tool supports.",
      },
      {
        title: "Up to 320kbps",
        body: "Audio encodes at the best quality the source offers, up to 320kbps MP3.",
      },
      {
        title: "No ads on the file",
        body: "The MP3 you get is clean audio only. Nothing is added to the file itself.",
      },
      {
        title: "Free, no account",
        body: "No account, no registration and no daily limit on conversions.",
      },
    ],
    stepsHeading: "How to convert a video link to MP3",
    steps: [
      {
        title: "Copy the link",
        body: "Copy the share link of the video from any supported site or app.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Pick MP3 in the Audio tab",
        body: "The audio converts and downloads to your device once it is ready.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac. The conversion runs on the server, so there is nothing to install.",
    faqs: [
      {
        q: "How do I convert a video link to MP3?",
        a: "Paste the link into the box above, wait for it to look the video up, then open the Audio tab and pick an MP3 option instead of a video quality.",
      },
      {
        q: "Which sites work with this MP3 converter?",
        a: "Any of the 1,000+ sites this tool supports, including TikTok, Instagram, Facebook, YouTube, X and SoundCloud.",
      },
      {
        q: "What is the maximum MP3 quality?",
        a: "Audio converts at the best bitrate the source video offers, up to 320kbps.",
      },
      {
        q: "Do I need to register or sign up?",
        a: "No. There is no account and no signup required.",
      },
      {
        q: "Is there a limit on how many files I can convert?",
        a: "No. The converter is free and needs no account. Fair-use limits keep it running for everyone.",
      },
      {
        q: "Does the MP3 have ads or a watermark?",
        a: "No. The file is the plain audio track only, nothing is added to it.",
      },
    ],
  },
  {
    slug: "twitter-video-downloader",
    navLabel: "X / Twitter",
    title: "Twitter Video Downloader: Save X Videos and GIFs HD",
    description:
      "Download videos and GIFs from X, formerly Twitter, as HD MP4 files. Paste the tweet link and save the video for free. No login and no app required.",
    keywords: [
      "twitter video downloader",
      "x video downloader",
      "download twitter video",
      "save twitter video",
      "twitter gif download",
      "twitter to mp4",
    ],
    h1: "Twitter (X) Video Downloader",
    tagline:
      "Download videos and GIFs from X, formerly Twitter, as HD MP4 files. Paste the post link and save.",
    answer:
      "Paste a link to a public post on X and the video saves as an MP4 in the best quality the post holds. Photos from a post can be saved too, and audio on its own comes out as an MP3. It runs in your browser, so there is nothing to install and no login.",
    placeholder: "Paste a tweet / X post link here",
    badge: { label: "X / Twitter", color: "from-neutral-900 to-black" },
    features: [
      {
        title: "Videos and GIFs",
        body: "Tweet videos and animated GIFs both save as standard MP4 files.",
      },
      {
        title: "All qualities",
        body: "X serves several resolutions. Pick the HD option or a smaller file.",
      },
      {
        title: "x.com and twitter.com",
        body: "Links from both domains work, including share links from the mobile app.",
      },
      {
        title: "No account needed",
        body: "Public posts download without signing in to X.",
      },
    ],
    stepsHeading: "How to download a video from X",
    steps: [
      {
        title: "Copy the post link",
        body: "Tap Share on the post and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the MP4",
        body: "Choose a quality and the video downloads to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android and desktop browsers. No extension and no app required.",
    faqs: [
      {
        q: "How do I download a video from X?",
        a: "Copy the post link, paste it in the box above and pick an MP4 quality. The video saves right away.",
      },
      {
        q: "Do x.com links work?",
        a: "Yes. Both x.com and twitter.com links are supported.",
      },
      {
        q: "Can I download GIFs from Twitter?",
        a: "Yes. GIFs on X are actually short videos, so they save as MP4 files.",
      },
      {
        q: "Can I download from protected accounts?",
        a: "No. Only public posts are reachable.",
      },
      {
        q: "Can I extract audio from a Twitter video?",
        a: "Yes. After pasting the link, open the Audio tab and pick an MP3 option to download only the audio.",
      },
      {
        q: "Is this free?",
        a: "Yes. There is no registration and no limit on downloads.",
      },
    ],
  },
  {
    slug: "pinterest-video-downloader",
    navLabel: "Pinterest",
    title: "Pinterest Video Downloader: Save Videos and Idea Pins",
    description:
      "Download Pinterest videos and Idea Pins as HD MP4 files for free. Paste the pin link and save the video to your phone or computer. No login needed.",
    keywords: [
      "pinterest video downloader",
      "download pinterest video",
      "save pinterest video",
      "pinterest to mp4",
      "idea pin download",
    ],
    h1: "Pinterest Video Downloader",
    tagline:
      "Save Pinterest videos and Idea Pins as HD MP4 files. Works on any device, right in the browser.",
    placeholder: "Paste a Pinterest pin link here",
    badge: { label: "Pinterest", color: "from-red-500 to-rose-600" },
    features: [
      {
        title: "Video pins and Idea Pins",
        body: "Classic video pins and multi-page Idea Pins are both supported.",
      },
      {
        title: "HD MP4 output",
        body: "Videos save in the best quality Pinterest hosts, as universal MP4 files.",
      },
      {
        title: "pin.it short links",
        body: "Share links from the mobile app resolve on their own. Paste them as they are.",
      },
      {
        title: "Free to use",
        body: "No account and no watermark. Download as many pins as you like.",
      },
    ],
    stepsHeading: "How to download a Pinterest video",
    steps: [
      {
        title: "Copy the pin link",
        body: "Tap the Share icon on the pin and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the video",
        body: "Pick a quality and the MP4 downloads to your device.",
      },
    ],
    deviceNote:
      "Works in any modern browser on iPhone, Android, Windows and Mac.",
    faqs: [
      {
        q: "How do I download a Pinterest video?",
        a: "Copy the pin's link from the Share menu, paste it above and choose an MP4 quality to save it.",
      },
      {
        q: "Do pin.it short links work?",
        a: "Yes. Paste the pin.it link exactly as Pinterest gives it to you.",
      },
      {
        q: "Can I save Idea Pins?",
        a: "Public Idea Pins download as video files.",
      },
      {
        q: "Can I download from secret boards?",
        a: "No. Only pins that are publicly visible can be reached.",
      },
      {
        q: "Is this Pinterest downloader free?",
        a: "Yes, with no limits and no signup.",
      },
    ],
  },
  {
    slug: "reddit-video-downloader",
    navLabel: "Reddit",
    title: "Reddit Video Downloader: Save Videos with Audio",
    description:
      "Free Reddit video downloader. Paste a post link and save Reddit videos as MP4 with sound included. Works on iPhone, Android and PC, no login needed.",
    keywords: [
      "reddit video downloader",
      "download reddit video",
      "save reddit video",
      "reddit video with audio",
      "reddit video download mp4",
      "reddit downloader online",
    ],
    h1: "Reddit Video Downloader",
    tagline:
      "Save Reddit videos as MP4 files with the audio included. Paste the post link and download.",
    placeholder: "Paste a Reddit post link here",
    badge: { label: "Reddit", color: "from-orange-500 to-orange-600" },
    features: [
      {
        title: "Audio included",
        body: "Reddit stores video and sound separately. This tool merges them so the MP4 plays with audio.",
      },
      {
        title: "Works with v.redd.it links",
        body: "Paste the post link or the direct video link, both work the same way.",
      },
      {
        title: "No account needed",
        body: "Public posts download without signing in to Reddit.",
      },
      {
        title: "Free to use",
        body: "No limits and no signup. Paste a link and download.",
      },
    ],
    stepsHeading: "How to download a Reddit video",
    steps: [
      {
        title: "Copy the post link",
        body: "Tap Share on the Reddit post and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the MP4",
        body: "Pick a quality and the video downloads with sound.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser.",
    faqs: [
      {
        q: "Why do some Reddit downloaders have no sound?",
        a: "Reddit hosts a video's picture and its audio as two separate files. This tool combines them automatically so the download plays with sound.",
      },
      {
        q: "How do I download a Reddit video?",
        a: "Copy the post link, paste it above and choose an MP4 quality. The video and audio download together.",
      },
      {
        q: "Can I download from private subreddits?",
        a: "No. Only posts that are publicly visible can be downloaded.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no account and no download limit.",
      },
    ],
  },
  {
    slug: "linkedin-video-downloader",
    navLabel: "LinkedIn",
    title: "LinkedIn Video Downloader: Save Videos in HD Free",
    description:
      "Free LinkedIn video downloader. Paste a post link and save LinkedIn videos in HD MP4 to your phone or computer. No login and no software to install.",
    keywords: [
      "linkedin video downloader",
      "download linkedin video",
      "save linkedin video",
      "linkedin video download mp4",
    ],
    h1: "LinkedIn Video Downloader",
    tagline:
      "Save LinkedIn videos in HD MP4. Paste the post link and download straight to your device.",
    placeholder: "Paste a LinkedIn post link here",
    badge: { label: "LinkedIn", color: "from-blue-700 to-blue-600" },
    features: [
      {
        title: "HD MP4 quality",
        body: "Videos save in the best quality LinkedIn offers for that post.",
      },
      {
        title: "No login required",
        body: "Public LinkedIn posts download without signing in.",
      },
      {
        title: "Free to use",
        body: "No account and no limit on how many videos you save.",
      },
      {
        title: "Works everywhere",
        body: "Use it on desktop or mobile, in any modern browser.",
      },
    ],
    stepsHeading: "How to download a LinkedIn video",
    steps: [
      {
        title: "Copy the post link",
        body: "Click Share on the LinkedIn post and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the video",
        body: "Pick a quality and the MP4 downloads to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser.",
    faqs: [
      {
        q: "How do I download a LinkedIn video?",
        a: "Copy the post's link, paste it above and choose an MP4 quality to save it.",
      },
      {
        q: "Can I download videos from a private LinkedIn profile?",
        a: "No. Only posts that are publicly visible can be downloaded.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no login and no limit on downloads.",
      },
    ],
  },
  {
    slug: "vimeo-video-downloader",
    navLabel: "Vimeo",
    title: "Vimeo Video Downloader: Save Videos in HD Free",
    description:
      "Free Vimeo video downloader online. Paste a Vimeo link and save the video in HD MP4 to your phone or computer. No login and no software required.",
    keywords: [
      "vimeo video downloader",
      "download vimeo video",
      "save vimeo video",
      "vimeo to mp4",
      "vimeo downloader online",
    ],
    h1: "Vimeo Video Downloader",
    tagline:
      "Save Vimeo videos in HD MP4. Paste the link and download straight to your device.",
    placeholder: "Paste a Vimeo video link here",
    badge: { label: "Vimeo", color: "from-sky-500 to-cyan-500" },
    features: [
      {
        title: "HD quality",
        body: "Videos download in the best quality that Vimeo makes available for that link.",
      },
      {
        title: "No login required",
        body: "Public Vimeo videos download without signing in.",
      },
      {
        title: "Free to use",
        body: "No account and no limit on downloads.",
      },
      {
        title: "Any device",
        body: "Works on iPhone, Android, Windows and Mac in the browser.",
      },
    ],
    stepsHeading: "How to download a Vimeo video",
    steps: [
      {
        title: "Copy the video link",
        body: "Copy the Vimeo page URL from your browser's address bar or the Share option.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the video",
        body: "Pick a quality and the MP4 downloads to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser.",
    faqs: [
      {
        q: "How do I download a Vimeo video?",
        a: "Paste the video's link above and choose an MP4 quality to save it.",
      },
      {
        q: "Can I download password-protected Vimeo videos?",
        a: "No. Only videos that are publicly viewable without a password can be downloaded.",
      },
      {
        q: "Why does a Vimeo link say the video can only be played on another website?",
        a: "Many Vimeo owners limit a video to their own website, so Vimeo refuses to play it anywhere else, including here. This is the most common reason a Vimeo link fails on this site. Paste the address of the page where the video plays instead of the vimeo.com link. The downloader finds the Vimeo player on that page and saves the video from there.",
      },
      {
        q: "Why are some Vimeo videos refused even though they play?",
        a: "Some Vimeo videos, often paid films and courses, are locked with encryption known as DRM. They play in the browser but the file cannot be saved, and this site does not try to get around that lock.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no login and no download limit.",
      },
    ],
  },
  {
    slug: "dailymotion-video-downloader",
    navLabel: "Dailymotion",
    title: "Dailymotion Video Downloader: Save Videos Free",
    description:
      "Free Dailymotion video downloader. Paste a Dailymotion link and save the video as MP4 in the best available quality. No login, no app, no cost.",
    keywords: [
      "dailymotion video downloader",
      "download dailymotion video",
      "dailymotion to mp4",
      "save dailymotion video",
    ],
    h1: "Dailymotion Video Downloader",
    tagline:
      "Save Dailymotion videos as MP4 files. Paste the link and download in under a minute.",
    placeholder: "Paste a Dailymotion video link here",
    badge: { label: "Dailymotion", color: "from-sky-600 to-blue-600" },
    features: [
      {
        title: "Best available quality",
        body: "Videos download in the highest resolution Dailymotion offers for that link.",
      },
      {
        title: "No login needed",
        body: "Public videos download without signing in to Dailymotion.",
      },
      {
        title: "Free to use",
        body: "No account and no limits on downloads.",
      },
      {
        title: "Works everywhere",
        body: "Use it on desktop or mobile in any modern browser.",
      },
    ],
    stepsHeading: "How to download a Dailymotion video",
    steps: [
      {
        title: "Copy the video link",
        body: "Copy the Dailymotion page URL from your browser's address bar.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the video",
        body: "Pick a quality and the MP4 downloads to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser.",
    faqs: [
      {
        q: "How do I download a Dailymotion video?",
        a: "Paste the video's link above and choose an MP4 quality to save it.",
      },
      {
        q: "How often do Dailymotion links work here?",
        a: "In the 30 days to 25 November 2026, 51 of the 53 Dailymotion links pasted on this site loaded and could be saved. Both failures were videos the owner had blocked in some countries.",
      },
      {
        q: "Why does a Dailymotion video say it is not available in my country?",
        a: "The owner can block a video in some countries. Our server is in France, so a video blocked there cannot be saved here, even if it plays for you. Try another upload of the same video.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no signup and no limit on downloads.",
      },
    ],
  },
  {
    slug: "soundcloud-mp3-downloader",
    navLabel: "SoundCloud",
    title: "SoundCloud MP3 Downloader: Save Tracks Free",
    description:
      "Free SoundCloud MP3 downloader. Paste a track link and save SoundCloud audio as MP3, up to 320kbps, straight to your phone or computer. No login needed.",
    keywords: [
      "soundcloud mp3 downloader",
      "download soundcloud mp3",
      "soundcloud downloader online",
      "soundcloud to mp3",
      "free music downloader",
      "download mp3 free",
    ],
    h1: "SoundCloud MP3 Downloader",
    tagline:
      "Save SoundCloud tracks as MP3 files. Paste the track link and download in under a minute.",
    placeholder: "Paste a SoundCloud track link here",
    badge: { label: "SoundCloud", color: "from-orange-400 to-amber-500" },
    features: [
      {
        title: "Up to 320kbps",
        body: "Tracks download at the best audio quality SoundCloud offers for that link.",
      },
      {
        title: "No login needed",
        body: "Public tracks download without signing in to SoundCloud.",
      },
      {
        title: "Free to use",
        body: "No account, no signup, and no ads added to the file.",
      },
      {
        title: "Any device",
        body: "Works on iPhone, Android, Windows and Mac in the browser.",
      },
    ],
    stepsHeading: "How to download a SoundCloud track",
    steps: [
      {
        title: "Copy the track link",
        body: "Tap Share on the SoundCloud track and choose Copy Link.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download.",
      },
      {
        title: "Save the MP3",
        body: "The track downloads as an MP3 file to your device.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser.",
    faqs: [
      {
        q: "How do I download a SoundCloud track as MP3?",
        a: "Paste the track's link above and press Download. The MP3 saves to your device once it is ready.",
      },
      {
        q: "Can I download private or unavailable tracks?",
        a: "No. Only tracks that are publicly streamable on SoundCloud can be downloaded.",
      },
      {
        q: "Is this free?",
        a: "Yes, with no login and no limit on downloads.",
      },
    ],
  },
  {
    // Suno locks song audio (see src/lib/suno.ts), so this page saves what
    // Suno leaves open and explains the download limits people run into.
    // Every fact about the limits comes from Suno's help pages, read
    // 2026-12-13 (help.suno.com articles 13876865, 13926209, 13614785).
    // Recheck them before changing a number.
    slug: "sunodownloader",
    navLabel: "Suno",
    title: "Suno AI Downloader: Cover Art, Lyrics and Download Limits",
    description:
      "Paste a Suno song link to save its cover art and lyrics for free. See how Suno download limits work and what still costs a download on each plan.",
    keywords: [
      "suno downloader",
      "suno ai downloader",
      "suno download",
      "download suno songs",
      "suno song downloader",
      "suno music downloader",
      "suno to mp3",
      "suno download limit",
      "suno downloads per month",
      "suno downloads are not available for this song",
      "how to download suno songs",
      "suno cover art downloader",
      "suno lyrics",
    ],
    h1: "Suno AI Downloader",
    tagline:
      "Paste a Suno song link to save the cover art and the full lyrics. Below, Suno's download limits in plain words, so you know what still costs a download.",
    answer:
      "Paste a Suno song link and you get the cover art in full size, the full lyrics and the song details, free and without an account. The audio stays locked: Suno keeps MP3, WAV and video files inside your Suno account, and since 3 September 2026 every plan has a download limit. Below we explain how that limit counts.",
    placeholder: "Paste a Suno song link here",
    badge: { label: "Suno", color: "from-neutral-800 to-neutral-950" },
    features: [
      {
        title: "Cover art in full size",
        body: "Save the song's cover as a 1024 by 1024 picture, the same one Suno shows on the song page.",
      },
      {
        title: "The full lyrics",
        body: "Read the words with their verse and chorus tags, copy them in one tap, or save them as a text file.",
      },
      {
        title: "Song details",
        body: "See the title, who made it, how long it runs and the style it was made in.",
      },
      {
        title: "Download limits explained",
        body: "What counts as one download on Suno, what doesn't, and when your allowance comes back.",
      },
    ],
    stepsHeading: "How to use the Suno downloader",
    steps: [
      {
        title: "Copy the song link",
        body: "In Suno, open the song, tap Share and then Copy Link. Short links that start with suno.com/s work too.",
      },
      {
        title: "Paste it here",
        body: "Put the link in the box at the top of this page and press Download. The cover and the lyrics show up in a few seconds.",
      },
      {
        title: "Save what you need",
        body: "Save the cover art, copy the lyrics or save them as a text file. For the audio, use Download in your Suno account.",
      },
    ],
    deviceNote:
      "Works on iPhone, Android, Windows and Mac in any browser. You never sign in here, and we never ask for your Suno login.",
    faqs: [
      {
        q: "Can I download the audio of a Suno song here?",
        a: "No. Suno locks the audio files, and getting around that lock would mean breaking Suno's protection, which we won't do. Here you can save the cover art, the lyrics and the song details. The MP3, WAV or video comes from Download in your Suno account.",
      },
      {
        q: "What are Suno's download limits?",
        a: "Since 3 September 2026, Pro gives 20 song downloads a month and Premier gives 60, both reset on your billing date. Free accounts made before that date have up to 7 trial downloads in total, for personal use only. Newer free accounts only get trial downloads now and then. Unused downloads don't carry over.",
      },
      {
        q: "Does downloading the same song again use another download?",
        a: "No. Suno counts each song once. Getting it again, getting it in another format, or getting its stems doesn't use another download. A download that fails or stops halfway doesn't count either.",
      },
      {
        q: "Why does Suno say downloads are not available for this song?",
        a: "Suno's help pages don't explain that exact message. Check how many downloads you have left in your Suno account. When they are used up, Suno lets you buy more, and on Pro or Premier your allowance comes back on your billing date.",
      },
      {
        q: "Do the limits apply to songs I made before September 2026?",
        a: "Yes. Suno says the limits cover all music on Suno from 3 September 2026, including older songs. Every song stays playable and shareable by link, even on the free plan.",
      },
      {
        q: "Is listening to Suno songs limited too?",
        a: "No. Suno says streaming and sharing stay unlimited on every plan. Only downloading files counts against the limit.",
      },
      {
        q: "Can I use downloaded Suno songs commercially?",
        a: "Suno says songs downloaded on Pro or Premier come with commercial rights. Trial downloads on the free plan are for personal use only.",
      },
      {
        q: "Do I need a Suno account to use this page?",
        a: "No. Paste a public Suno song link, or a private one that its owner shared with you. You don't sign in here.",
      },
    ],
  },
];

export function getToolPage(slug: string): ToolPage | undefined {
  return TOOL_PAGES.find((t) => t.slug === slug);
}
