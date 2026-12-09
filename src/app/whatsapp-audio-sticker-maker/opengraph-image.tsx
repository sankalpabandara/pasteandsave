import { stickerCard } from "@/lib/sticker-og";

export const alt = "WhatsApp Audio Sticker Maker on PasteAndSave";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return stickerCard("WhatsApp Audio Sticker Maker", "Make a sticker that plays a few seconds of sound. Free.", false);
}
