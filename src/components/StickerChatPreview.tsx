import { StickerIcon } from "@/components/StickerIcons";

// A picture of what happens in our WhatsApp group, drawn like the app: you
// send your code, and our bot answers with the sticker. It shows the step
// that is hardest to explain in words. The code in it is an example.

const SAMPLE_CODE = "PASTEANDSAVE=4f9c2a7b1e";

export default function StickerChatPreview() {
  return (
    <figure className="overflow-hidden rounded-2xl border border-(--wa-track) bg-(--wa-panel) shadow-(--wa-shadow)">
      <div className="flex items-center gap-3 bg-(--wa-bar) px-4 py-3 text-(--wa-on-bar)">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-[#dfe5e7] text-[#8696a0]">
          <StickerIcon name="group" className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">PasteAndSave Stickers</p>
          <p className="truncate text-sm">Our bot, you and other members</p>
        </div>
      </div>

      <div className="wa-chat space-y-3 px-4 py-5" aria-hidden="true">
        <div className="flex justify-end pe-2">
          <div className="wa-out max-w-[85%] px-2.5 pb-1.5 pt-2 text-(--wa-ink)">
            <p className="break-all font-mono text-[15px]">{SAMPLE_CODE}</p>
            <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] opacity-70">
              10:24
              <StickerIcon name="ticks" className="size-4 text-(--wa-tick) opacity-100" />
            </p>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <div className="relative">
            {/* A sticker has no bubble: just the picture, with a speaker
                button when it has sound. */}
            <svg viewBox="0 0 120 120" className="size-32 drop-shadow-[0_1px_1px_rgba(11,20,26,0.25)]">
              <rect x="4" y="4" width="112" height="112" rx="28" fill="#ffffff" />
              <rect x="12" y="12" width="96" height="96" rx="22" fill="#25d366" />
              <g fill="#ffffff">
                <rect x="30" y="50" width="8" height="20" rx="4" />
                <rect x="44" y="38" width="8" height="44" rx="4" />
                <rect x="58" y="30" width="8" height="60" rx="4" />
                <rect x="72" y="42" width="8" height="36" rx="4" />
                <rect x="86" y="52" width="8" height="16" rx="4" />
              </g>
            </svg>
            <span className="absolute bottom-2 start-2 grid size-7 place-items-center rounded-full bg-black/55 text-white">
              <StickerIcon name="sound" className="size-4" />
            </span>
          </div>
          <p className="pb-1 text-[11px] text-(--wa-muted)">10:24</p>
        </div>
      </div>

      <figcaption className="border-t border-(--wa-line) bg-(--wa-panel) px-4 py-3 text-sm text-(--wa-muted)">
        You send the code, our bot answers with your sticker. Tap the speaker to hear it.
      </figcaption>
    </figure>
  );
}
