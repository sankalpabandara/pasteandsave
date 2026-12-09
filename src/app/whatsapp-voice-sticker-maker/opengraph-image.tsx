import { stickerCard } from "@/lib/sticker-og";

export const alt = "WhatsApp Voice Sticker Maker on PasteAndSave";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return stickerCard("WhatsApp Voice Sticker Maker", "Put your own voice on a sticker. Record or choose a file. Free.", true);
}
