import { ImageResponse } from "next/og";

// The share card: flat, plain type. Generated at build time.

export const alt = "WhatsApp Status Video Compressor on PasteAndSave";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "#14121c",
          padding: "0 90px",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 740 }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: "#c4b5fd" }}>PasteAndSave</div>
          <div style={{ display: "flex", marginTop: 24, fontSize: 74, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2 }}>
            WhatsApp Status Video Compressor
          </div>
          <div style={{ display: "flex", marginTop: 28, fontSize: 34, lineHeight: 1.3, color: "#c9c6d6" }}>
            1080p or 720p, in 30 or 60 second parts. Free, and your video stays on your device.
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 230,
            height: 400,
            borderRadius: 28,
            background: "#7c3aed",
          }}
        >
          <svg width="110" height="110" viewBox="0 0 24 24" fill="#ffffff">
            <path d="M8 5v14l11-7z" />
          </svg>
        </div>
      </div>
    ),
    size,
  );
}
