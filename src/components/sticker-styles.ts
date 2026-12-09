// The looks the sticker page's parts share, in WhatsApp's colours from the .wa
// block in globals.css. Every tap target is at least 44 pixels tall, and the
// main buttons fill the width, so the tool is easy to use with a thumb on any
// phone.

export const CARD = "rounded-2xl bg-(--wa-panel) shadow-(--wa-shadow)";
export const PRIMARY =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-(--wa-accent) px-6 text-base font-semibold text-(--wa-on-accent) transition-colors hover:bg-(--wa-accent-hover)";
export const SECONDARY =
  "flex min-h-11 items-center justify-center gap-2 rounded-full border border-(--wa-edge) px-4 text-sm font-semibold text-(--wa-accent) transition-colors hover:bg-(--wa-raised) disabled:cursor-not-allowed disabled:opacity-60";
// A row in a list of actions, like the options under a chat's info in WhatsApp.
export const ROW =
  "flex min-h-12 w-full items-center gap-4 px-1 text-start text-[15px] font-medium text-(--wa-ink) transition-colors hover:bg-(--wa-raised)";
export const ROW_ICON = "size-5 shrink-0 text-(--wa-accent)";
export const NUMBER =
  "grid size-7 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-sm font-bold text-(--wa-on-accent)";
export const SPINNER = "size-5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none";
