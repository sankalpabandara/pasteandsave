import { ImageResponse } from "next/og";

// The share card for the sticker pages, in WhatsApp's own colours (the same
// values as the .wa block in globals.css): the chat wallpaper behind, a sent
// message with the sticker's speaker button, the title in plain dark type.
// Flat, no gradients. Generated at build time, so it costs nothing at runtime.

export const STICKER_OG_SIZE = { width: 1200, height: 630 };

const INK = "#111b21";
const MUTED = "#54656f";
const WALL = "#efeae2";
const BUBBLE = "#d9fdd3";
const ACCENT = "#008069";

export function stickerCard(title: string, line: string, voice: boolean): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: WALL,
          padding: "0 80px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 60 }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: ACCENT }}>PasteAndSave</div>
          <div
            style={{
              display: "flex",
              marginTop: 24,
              fontSize: 76,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: -2,
              color: INK,
            }}
          >
            {title}
          </div>
          <div style={{ display: "flex", marginTop: 28, fontSize: 36, lineHeight: 1.3, color: MUTED }}>{line}</div>
        </div>

        <div style={{ display: "flex", width: 380, justifyContent: "flex-end" }}>
          {/* a sent message holding the sticker */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              padding: "34px 34px 18px",
              borderRadius: 32,
              borderTopRightRadius: 8,
              background: BUBBLE,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 250,
                height: 250,
                borderRadius: 28,
                background: ACCENT,
              }}
            >
              {voice ? (
                <svg width="150" height="150" viewBox="0 0 24 24" fill="#ffffff">
                  <path d="M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z" />
                </svg>
              ) : (
                <svg width="150" height="150" viewBox="0 0 24 24" fill="#ffffff">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                </svg>
              )}
            </div>
            <div style={{ display: "flex", alignSelf: "flex-end", marginTop: 10, fontSize: 24, color: MUTED }}>
              12:30
            </div>
          </div>
        </div>
      </div>
    ),
    { ...STICKER_OG_SIZE },
  );
}
