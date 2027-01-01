// The words of the Sri Lanka campaign in front of the Status compressor: what
// the page says, and the two texts our WhatsApp number sends with the film.
//
// The Sinhala texts marked as approved were given by the site's owner. They are
// used letter for letter, dashes included, and a test holds them to that. The
// rest of the Sinhala, and all of the Tamil, was written for the page.
//
// Kept free of imports so the tests can load it directly.

export const CAMPAIGN_LANGS = ["en", "si", "ta"] as const;
export type CampaignLang = (typeof CAMPAIGN_LANGS)[number];
export const CAMPAIGN_LANG_NAMES: Record<CampaignLang, string> = { en: "English", si: "සිංහල", ta: "தமிழ்" };

/** Goes under the film, for the people who see the visitor's Status. Approved. {link} is our page. */
export const FILM_CAPTION = `WhatsApp Status එකක් නිසා සිරිපාලගේ ආප්ප කඩේට වෙච්ච වැඩේ! 😂

ඔයත් ලස්සනට හදපු වීඩියෝවක් WhatsApp Status දැම්මට පස්සේ Quality එක නැති වෙනවද?

මෙන්න ඒකට නොමිලේ විසඳුමක්! 🔥

🔗 {link}

කිසිම App එකක් Install කරන්න ඕනෙත් නෑ. ඔයාගේ යාළුවන්ටත් මේක යවන්න! ❤️🇱🇰`;

/** Comes after the film as a message of its own, for the visitor alone. Approved. */
export const FILM_MESSAGE = `අපේ අලුත් වැඩකට ඔයාගේ සහයෝගයත් වටිනවා! ❤️🇱🇰

අපි මේ සේවාව හැදුවේ WhatsApp Status දාන හැමෝටම තියෙන පොදු ප්‍රශ්නයකට නොමිලේ විසඳුමක් ලබාදෙන්න.

අපේ අරමුණ මේ සේවාව ලංකාවේ පුළුවන් තරම් පිරිසක් අතරට ගෙනියන එකයි. ඒ වෙනුවෙන් ඔයාගේ WhatsApp Status එකට එක් කරන මේ පුංචි වීඩියෝව අපිට ලොකු සහයෝගයක්.

මේ වීඩියෝව Caption එකත් සමඟ ඔයාගේ WhatsApp Status එකට එක් කරලා, අපේ මේ අලුත් වැඩේ තවත් කෙනෙකුට හඳුන්වලා දෙන්න.

ඉන්පසුව නැවත Website එකට පිවිස ඔයාගේ Access එක සක්‍රීය කරගන්න. මේ සේවාව දිගටම නොමිලේ භාවිත කරන්න පුළුවන්.

අපේ ගමනට ඔයත් කොටසක් වෙනවට ස්තූතියි! ❤️

— Paste & Save Team`;

/** The words an admin can change, per language. */
export const EDITABLE_WORDS = ["headline", "body", "get"] as const;
export type EditableWord = (typeof EDITABLE_WORDS)[number];

export type CampaignWords = {
  headline: string;
  /** Paragraphs have an empty line between them. */
  body: string;
  get: string;
  /** Under the page's name: what the lock is for. */
  locked: string;
  /** Under the button: what it does. */
  how: string;
  /** The way to the compressor, in three lines. received takes the place of the first once the code is here. */
  stepCode: string;
  stepVideo: string;
  stepStatus: string;
  number: string;
  privacy: string;
  watch: string;
  filmTitle: string;
  filmLabel: string;
  preparing: string;
  sendTitle: string;
  sendBody: string;
  openAgain: string;
  notOpen: string;
  notOpenBody: string;
  message: string;
  ourNumber: string;
  copy: string;
  copied: string;
  received: string;
  sending: string;
  sent: string;
  delivered: string;
  next: string;
  howToPost: string;
  postSteps: string[];
  copyCaption: string;
  confirm: string;
  resend: string;
  expired: string;
  failed: string;
  /** From here to cookies: for sharing the film straight from the page, without our WhatsApp number. */
  instead: string;
  /** Takes the place of the last paragraph of body. "" when an admin changed body. */
  directBody: string;
  share: string;
  download: string;
  howFilm: string;
  howLink: string;
  howFile: string;
  loading: string;
  tapAgain: string;
  cancelled: string;
  linkInstead: string;
  taken: string;
  cookies: string;
  quick: string;
  lost: string;
  wait: string;
  done: string;
};

export const CAMPAIGN_WORDS: Record<CampaignLang, CampaignWords> = {
  si: {
    // Approved: headline and body.
    headline: "අපේ අලුත් වැඩකට ඔයාගේ සහයෝගයත් වටිනවා! ❤️🇱🇰",
    body: `WhatsApp Status දානකොට Video Quality එක නැතිවෙන ප්‍රශ්නෙට අපි මේ නොමිලේ සේවාව හැදුවා. ඒක ලංකාවේ තවත් පිරිසක් අතරට ගෙනියන්න ඔයාගේ WhatsApp Status එකත් අපිට වටිනවා.

අපේ වීඩියෝ එක WhatsApp හරහා ලබාගෙන, Caption එකත් එක්ක ඔයාගේ Status එකට එක් කරන්න. ඉන්පසුව මේ සේවාව දිගටම නොමිලේ භාවිත කරන්න පුළුවන්.`,
    get: "WhatsApp එකෙන් Unlock කරන්න",
    locked: "මේක දැන් lock වෙලා තියෙන්නේ. අපේ වීඩියෝ එක එක පාරක් ඔයාගේ Status එකට දැම්මම නොමිලේම open වෙනවා.",
    how: "Button එක එබුවම WhatsApp එක open වෙනවා. එතන ඔයාගේ code එක type වෙලා තියෙයි. ඒක Send කළාම කරන්න ඕන දේවලුයි, වීඩියෝ එකයි, Caption එකයි ඒ chat එකටම එනවා.",
    stepCode: "Code එක WhatsApp එකෙන් යවන්න",
    stepVideo: "වීඩියෝ එකයි Caption එකයි ලබාගන්න",
    stepStatus: "ඒක ඔයාගේ Status එකට දාන්න",
    number: "ඔයා message එකක් එවන නිසා ඔයාගේ WhatsApp number එක අපිට පේනවා. ඒක පාවිච්චි කරන්නේ මේ වීඩියෝ එක යවන්න විතරයි.",
    privacy: "Privacy policy එක",
    watch: "වීඩියෝ එක බලන්න",
    filmTitle: "මේ තමයි වීඩියෝ එක",
    filmLabel: "ඔයාට WhatsApp එකෙන් එන වීඩියෝ එක",
    preparing: "පොඩ්ඩක් ඉන්න",
    sendTitle: "දැන් WhatsApp එකේ Send කරන්න",
    sendBody: "ඔයාගේ code එක type වෙලා තියෙනවා. ඒක එහෙම්මම Send කරන්න. ඒක ලැබුණ ගමන් මෙතනින් confirm වෙනවා.",
    openAgain: "WhatsApp එකට යන්න",
    notOpen: "WhatsApp එක open වුණේ නැද්ද?",
    notOpenBody: "ඔයාගේ phone එකේ WhatsApp එකෙන් මේ message එක මේ number එකට යවන්න.",
    message: "Message එක",
    ourNumber: "අපේ WhatsApp number එක",
    copy: "Copy කරන්න",
    copied: "Copy වුණා",
    received: "Code එක confirm වුණා",
    // Approved: sending, sent, and next, confirm and done below.
    sending: "වීඩියෝ එක WhatsApp එකට යවමින් පවතිනවා...",
    sent: "වීඩියෝ එක ඔයාගේ WhatsApp එකට යැව්වා!",
    delivered: "වීඩියෝ එක ඔයාගේ phone එකට ලැබුණා",
    next: "වීඩියෝ එක Caption එකත් එක්ක Status එකට එක් කරලා නැවත මෙතනින් ඉදිරියට යන්න.",
    howToPost: "Status එකට දාන්නේ කොහොමද?",
    postSteps: [
      "WhatsApp chat එකේ වීඩියෝ එක ටිකක් වෙලා ඔබාගෙන ඉඳලා Forward ඔබන්න.",
      "My status තෝරලා Send කරන්න. වීඩියෝ එක කපන්න එපා.",
      "Caption එක ආවේ නැත්නම් මෙතනින් copy කරලා paste කරන්න.",
    ],
    copyCaption: "Caption එක copy කරන්න",
    confirm: "I've Shared the Video — Continue",
    resend: "වීඩියෝ එක ආවේ නැත්නම් ආයෙත් ගන්න",
    expired: "ඒ code එකේ කාලය ඉවරයි. අලුත් එකක් ගන්න.",
    failed: "වීඩියෝ එක යවන්න බැරි වුණා. ආයෙත් එක පාරක් බලන්න.",
    instead: "අපේ WhatsApp එක මේ වෙලාවේ උත්තර දෙන්නේ නෑ. ඒ වෙනුවට වීඩියෝ එක කෙලින්ම මෙතනින් share කරන්න.",
    directBody: "අපේ වීඩියෝ එක Caption එකත් එක්ක ඔයාගේ WhatsApp Status එකට එක් කරන්න. ඉන්පසුව මේ සේවාව දිගටම නොමිලේ භාවිත කරන්න පුළුවන්.",
    share: "මගේ WhatsApp Status එකට Share කරන්න",
    download: "වීඩියෝ එක Download කරන්න",
    howFilm: "Button එක එබුවම යවන්න ඕන තැන ඔයාගේ phone එක අහනවා. WhatsApp තෝරලා My status ඔබන්න. Caption එකත් copy වෙලා තියෙනවා, ඒක ආවේ නැත්නම් paste කරන්න.",
    howLink: "WhatsApp එක අපේ message එකත් එක්ක open වෙනවා. My status තෝරලා Send කරන්න.",
    howFile: "වීඩියෝ එක save කරගෙන, ඔයාගේ phone එකෙන් හරි WhatsApp Web එකෙන් හරි Status එකට දාන්න. ඊට පස්සේ ආයෙත් මෙතනට එන්න.",
    loading: "වීඩියෝ එක ලෑස්ති වෙනවා",
    tapAgain: "වීඩියෝ එක ලෑස්තියි. Button එක තව එක පාරක් ඔබන්න.",
    cancelled: "තාම share වුණේ නෑ. WhatsApp තෝරලා My status ඔබන්න.",
    linkInstead: "මේ browser එකෙන් වීඩියෝ එක යවන්න බෑ. ඒ වෙනුවට අපේ message එක share කරන්න.",
    taken: "වීඩියෝ එක දැන් ඔයාගේ Status එකේ තියෙනවද?",
    cookies: "ඔයාගේ browser එකේ cookies නවත්තලා තියෙනවා. මේ site එකට cookies allow කරලා page එක ආයෙත් load කරන්න.",
    quick: "ඒක වේගෙන් වැඩියි. ඉස්සෙල්ලා වීඩියෝ එක Status එකට දාලා ආයෙත් එන්න.",
    lost: "Internet එක චෙක් කරලා ආයෙත් බලන්න.",
    wait: "ටිකක් ඉඳලා ආයෙත් බලන්න.",
    done: "ඔයාගේ සහයෝගයට ස්තූතියි! දැන් ඔයාගේ වීඩියෝව Upload කරන්න පුළුවන්.",
  },
  ta: {
    headline: "எங்கள் புதிய முயற்சிக்கு உங்கள் ஆதரவும் பெறுமதியானது! ❤️",
    body: `WhatsApp Status போடும்போது வீடியோவின் தரம் குறைந்துவிடும் பிரச்சினைக்காக இந்த இலவச சேவையை உருவாக்கினோம். இதை இலங்கையில் இன்னும் பலரிடம் கொண்டு செல்ல உங்கள் WhatsApp Status எங்களுக்கு உதவும்.

எங்கள் வீடியோவை WhatsApp மூலம் பெற்று, அதன் Caption உடன் உங்கள் Status இல் போடுங்கள். அதன் பிறகு இந்தச் சேவையைத் தொடர்ந்து இலவசமாகப் பயன்படுத்தலாம்.`,
    get: "WhatsApp மூலம் Unlock செய்யுங்கள்",
    locked: "இது இப்போது பூட்டப்பட்டுள்ளது. எங்கள் வீடியோவை ஒருமுறை உங்கள் Status இல் போட்டால் இலவசமாகத் திறக்கும்.",
    how: "பொத்தானை அழுத்தியதும் WhatsApp திறக்கும். அங்கே உங்கள் code ஏற்கனவே எழுதப்பட்டிருக்கும். அதை அனுப்பினால் செய்ய வேண்டியவை, வீடியோ, அதன் Caption எல்லாம் அதே chat இல் வரும்.",
    stepCode: "Code ஐ WhatsApp இல் அனுப்புங்கள்",
    stepVideo: "வீடியோவையும் Caption ஐயும் பெறுங்கள்",
    stepStatus: "அதை உங்கள் Status இல் போடுங்கள்",
    number: "நீங்கள் எங்களுக்குச் செய்தி அனுப்புவதால் உங்கள் WhatsApp எண் எங்களுக்குத் தெரியும். இந்த வீடியோவை அனுப்ப மட்டுமே அதைப் பயன்படுத்துவோம்.",
    privacy: "தனியுரிமைக் கொள்கை",
    watch: "வீடியோவைப் பாருங்கள்",
    filmTitle: "இதுதான் வீடியோ",
    filmLabel: "WhatsApp இல் உங்களுக்கு வரும் வீடியோ",
    preparing: "கொஞ்சம் பொறுங்கள்",
    sendTitle: "இப்போது WhatsApp இல் அனுப்புங்கள்",
    sendBody: "உங்கள் code ஏற்கனவே எழுதப்பட்டுள்ளது. அதை அப்படியே அனுப்புங்கள். அது கிடைத்ததும் இங்கேயே உறுதியாகும்.",
    openAgain: "WhatsApp க்கு செல்லுங்கள்",
    notOpen: "WhatsApp திறக்கவில்லையா?",
    notOpenBody: "உங்கள் phone இல் உள்ள WhatsApp இலிருந்து இந்தச் செய்தியை இந்த எண்ணுக்கு அனுப்புங்கள்.",
    message: "செய்தி",
    ourNumber: "எங்கள் WhatsApp எண்",
    copy: "Copy செய்யுங்கள்",
    copied: "Copy செய்யப்பட்டது",
    received: "Code உறுதி செய்யப்பட்டது",
    sending: "வீடியோ உங்கள் WhatsApp க்கு அனுப்பப்படுகிறது...",
    sent: "வீடியோவை உங்கள் WhatsApp க்கு அனுப்பிவிட்டோம்!",
    delivered: "வீடியோ உங்கள் phone க்கு வந்துவிட்டது",
    next: "வீடியோவை Caption உடன் Status இல் போட்டுவிட்டு, மீண்டும் இங்கிருந்து தொடருங்கள்.",
    howToPost: "Status இல் எப்படிப் போடுவது?",
    postSteps: [
      "WhatsApp chat இல் வீடியோவைச் சிறிது நேரம் அழுத்திப் பிடித்து Forward ஐத் தேர்ந்தெடுங்கள்.",
      "My status ஐத் தேர்ந்தெடுத்து அனுப்புங்கள். வீடியோவை வெட்ட வேண்டாம்.",
      "Caption வரவில்லை என்றால் இங்கிருந்து copy செய்து paste செய்யுங்கள்.",
    ],
    copyCaption: "Caption ஐ copy செய்யுங்கள்",
    confirm: "வீடியோவைப் பகிர்ந்தேன், தொடருங்கள்",
    resend: "வீடியோ வரவில்லை என்றால் மீண்டும் பெறுங்கள்",
    expired: "அந்த code இன் நேரம் முடிந்துவிட்டது. புதிய ஒன்றைப் பெறுங்கள்.",
    failed: "வீடியோவை அனுப்ப முடியவில்லை. மீண்டும் ஒருமுறை முயற்சி செய்யுங்கள்.",
    instead: "எங்கள் WhatsApp இப்போது பதிலளிக்கவில்லை. அதற்குப் பதிலாக வீடியோவை நேரடியாக இங்கிருந்து பகிருங்கள்.",
    directBody: "எங்கள் வீடியோவை அதன் Caption உடன் உங்கள் WhatsApp Status இல் போடுங்கள். அதன் பிறகு இந்தச் சேவையைத் தொடர்ந்து இலவசமாகப் பயன்படுத்தலாம்.",
    share: "என் WhatsApp Status இல் பகிர்கிறேன்",
    download: "வீடியோவை Download செய்யுங்கள்",
    howFilm: "எங்கே அனுப்புவது என்று உங்கள் phone கேட்கும். WhatsApp ஐத் தேர்ந்தெடுத்து My status ஐ அழுத்துங்கள். Caption உம் copy செய்யப்பட்டுள்ளது, அது வரவில்லை என்றால் paste செய்யுங்கள்.",
    howLink: "எங்கள் செய்தியுடன் WhatsApp திறக்கும். My status ஐத் தேர்ந்தெடுத்து அனுப்புங்கள்.",
    howFile: "வீடியோவைச் சேமித்து, உங்கள் phone இலிருந்தோ WhatsApp Web இலிருந்தோ Status இல் போடுங்கள். பிறகு இங்கே திரும்பி வாருங்கள்.",
    loading: "வீடியோ தயாராகிறது",
    tapAgain: "வீடியோ தயார். பொத்தானை இன்னொரு முறை அழுத்துங்கள்.",
    cancelled: "இன்னும் பகிரப்படவில்லை. WhatsApp ஐத் தேர்ந்தெடுத்து My status ஐ அழுத்துங்கள்.",
    linkInstead: "இந்த browser வீடியோவை அனுப்ப முடியாது. அதற்குப் பதிலாக எங்கள் செய்தியைப் பகிருங்கள்.",
    taken: "வீடியோ இப்போது உங்கள் Status இல் உள்ளதா?",
    cookies: "உங்கள் browser இல் cookies தடுக்கப்பட்டுள்ளன. இந்தத் தளத்துக்கு cookies ஐ அனுமதித்துவிட்டு page ஐ மீண்டும் load செய்யுங்கள்.",
    quick: "அது மிக வேகமாக இருந்தது. முதலில் வீடியோவை Status இல் போட்டுவிட்டுத் தொடருங்கள்.",
    lost: "இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சி செய்யுங்கள்.",
    wait: "கொஞ்ச நேரம் கழித்து மீண்டும் முயற்சி செய்யுங்கள்.",
    done: "உங்கள் ஆதரவுக்கு நன்றி! இப்போது உங்கள் வீடியோவைப் போடலாம்.",
  },
  en: {
    headline: "Your support means a lot to our new project! ❤️",
    body: `Videos lose their quality when you put them on WhatsApp Status, so we made this free service. Your own WhatsApp Status can help it reach more people in Sri Lanka.

Get our video on WhatsApp and add it to your Status together with its caption. After that you can keep using this service for free.`,
    get: "Unlock with WhatsApp",
    locked: "Locked for now. Share our video on your Status once and it opens for you, free.",
    how: "WhatsApp opens with your code already typed. Send it, and the steps, the video and its caption come back in the same chat.",
    stepCode: "Send your code on WhatsApp",
    stepVideo: "Get the video and its caption",
    stepStatus: "Add it to your Status",
    number: "We see your WhatsApp number because you write to us. We only use it to send you this video.",
    privacy: "Privacy policy",
    watch: "Watch the video",
    filmTitle: "This is the video",
    filmLabel: "The video you get on WhatsApp",
    preparing: "One moment",
    sendTitle: "Now tap Send in WhatsApp",
    sendBody: "Your code is already typed. Send it as it is, and this page confirms it by itself.",
    openAgain: "Go to WhatsApp",
    notOpen: "WhatsApp did not open?",
    notOpenBody: "Send this message to this number from WhatsApp on your phone.",
    message: "Message",
    ourNumber: "Our WhatsApp number",
    copy: "Copy",
    copied: "Copied",
    received: "Code confirmed",
    sending: "Sending the video to your WhatsApp...",
    sent: "We sent the video to your WhatsApp!",
    delivered: "The video has reached your phone",
    next: "Add the video to your Status with its caption, then come back and continue from here.",
    howToPost: "How do I add it to my Status?",
    postSteps: [
      "In the WhatsApp chat, hold the video and tap Forward.",
      "Choose My status and send it. Do not trim the video.",
      "If the caption did not come along, copy it here and paste it.",
    ],
    copyCaption: "Copy the caption",
    confirm: "I've Shared the Video — Continue",
    resend: "Get the video again if it did not come",
    expired: "That code has run out. Get a new one.",
    failed: "The video could not be sent. Please try once more.",
    instead: "Our WhatsApp does not answer right now. Share the video straight from this page instead.",
    directBody: "Add our short video to your WhatsApp Status together with its caption. After that you can keep using this service for free.",
    share: "Share on my WhatsApp Status",
    download: "Download the video",
    howFilm: "Your phone asks where to send it. Choose WhatsApp, then My status. The caption is copied too, so paste it if it is missing.",
    howLink: "WhatsApp opens with our message. Choose My status and send it.",
    howFile: "Save the video and put it on your Status, from your phone or from WhatsApp Web. Then come back here.",
    loading: "Getting the video ready",
    tapAgain: "The video is ready. Tap the button once more.",
    cancelled: "It is not shared yet. Choose WhatsApp, then My status.",
    linkInstead: "This browser cannot send the video. Share our message instead.",
    taken: "Is the video on your Status now?",
    cookies: "Your browser is blocking cookies. Allow them for this site and load the page again.",
    quick: "That was very quick. Add the video to your Status first, then come back.",
    lost: "Check your connection and try again.",
    wait: "Please try again in a little while.",
    done: "Thank you for your support! You can upload your video now.",
  },
};
