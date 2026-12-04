import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import StickerMaker from "@/components/StickerMaker";
import StickerChatPreview from "@/components/StickerChatPreview";
import { StickerIcon } from "@/components/StickerIcons";
import AdSlot from "@/components/ads/AdSlot";
import NativeSlot from "@/components/ads/NativeSlot";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { downloaderText, getDict } from "@/i18n";
import {
  AUDIO_STICKER_FAQS,
  AUDIO_STICKER_GUIDE,
  AUDIO_STICKER_HERO,
  AUDIO_STICKER_META,
  AUDIO_STICKER_PATH,
  AUDIO_STICKER_QUICK_STEPS,
  AUDIO_STICKER_SOURCES,
  AUDIO_STICKER_STEPS,
} from "@/content/audio-sticker-guide";

// Rendered per request like the other tool pages, so the ad codes in the
// markup are the ones saved in the admin panel now, not at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: AUDIO_STICKER_META.title,
  description: AUDIO_STICKER_META.description,
  keywords: AUDIO_STICKER_META.keywords,
  // English only for now, so it names no other languages.
  alternates: { canonical: AUDIO_STICKER_PATH },
  openGraph: {
    title: AUDIO_STICKER_META.title,
    description: AUDIO_STICKER_META.description,
    url: AUDIO_STICKER_PATH,
    siteName: SITE_NAME,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: AUDIO_STICKER_META.title,
    description: AUDIO_STICKER_META.description,
  },
};

// The page's own looks, in WhatsApp's colours (the .wa block in globals.css).
const CARD = "rounded-2xl bg-(--wa-panel) shadow-(--wa-shadow)";
const NUMBER =
  "grid size-7 shrink-0 place-items-center rounded-full bg-(--wa-accent) text-sm font-bold text-(--wa-on-accent)";

const OTHER_TOOLS = [
  { href: "/tiktok-video-downloader", label: "TikTok downloader" },
  { href: "/instagram-video-downloader", label: "Instagram downloader" },
  { href: "/facebook-video-downloader", label: "Facebook downloader" },
  { href: "/youtube-video-downloader", label: "YouTube downloader" },
  { href: "/video-to-mp3-converter", label: "Video to MP3" },
];

export default function AudioStickerMakerPage() {
  const dict = getDict("en");
  const base = SITE_URL.replace(/\/$/, "");
  const pageUrl = `${base}${AUDIO_STICKER_PATH}`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: `${SITE_NAME} ${AUDIO_STICKER_HERO.h1}`,
      url: pageUrl,
      inLanguage: "en",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: AUDIO_STICKER_META.description,
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: "How to make a WhatsApp sticker with sound",
      step: AUDIO_STICKER_STEPS.map((s, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: s.title,
        text: s.body,
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: AUDIO_STICKER_FAQS.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: base },
        { "@type": "ListItem", position: 2, name: AUDIO_STICKER_HERO.h1, item: pageUrl },
      ],
    },
  ];

  return (
    <>
      {jsonLd.map((data, i) => (
        <JsonLd key={i} data={data} />
      ))}
      <Header path={AUDIO_STICKER_PATH} />
      {/* .wa dresses this page, and only this page, in WhatsApp's colours
          (see globals.css). */}
      <main className="wa">
        <section className="pb-10 pt-8 sm:pb-14 sm:pt-12">
          <div className="mx-auto max-w-xl px-4 text-center">
            <h1 className="text-balance text-[1.75rem] font-bold leading-tight sm:text-4xl">{AUDIO_STICKER_HERO.h1}</h1>
            <p className="mt-2 text-(--wa-muted) sm:text-lg">{AUDIO_STICKER_HERO.tagline}</p>
          </div>
          <div className="mt-6">
            <StickerMaker text={downloaderText("en")} />
          </div>
          <div className="mx-auto mt-4 max-w-xl px-4">
            <div className={`${CARD} p-4 sm:p-5`}>
              <h2 className="text-balance text-lg font-bold">
                Make a WhatsApp audio sticker in {AUDIO_STICKER_QUICK_STEPS.length} steps
              </h2>
              <ol className="mt-2 divide-y divide-(--wa-line)">
                {AUDIO_STICKER_QUICK_STEPS.map((step, i) => (
                  <li key={step} className="flex items-center gap-3 py-2.5">
                    <span aria-hidden="true" className={NUMBER}>
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <AdSlot slot="toolTop" className="px-4 py-6" label={dict.ads.label} />

        <section id="steps" className="py-10 sm:py-14">
          <div className="mx-auto max-w-4xl px-4">
            <h2 className="text-center text-xl font-bold sm:text-2xl">From clip to sticker in three steps</h2>
            <div className="mt-6 grid items-start gap-4 md:grid-cols-2 md:gap-6">
              <ol className={`${CARD} divide-y divide-(--wa-line) px-4 sm:px-5`}>
                {AUDIO_STICKER_STEPS.map((s, i) => (
                  <li key={s.title} className="flex gap-3 py-4">
                    <span aria-hidden="true" className={NUMBER}>
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold">{s.title}</h3>
                      <p className="mt-0.5 text-sm text-(--wa-muted)">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <StickerChatPreview />
            </div>
          </div>
        </section>

        <article className="mx-auto max-w-3xl px-4 py-4 sm:py-8">
          <div className={`${CARD} divide-y divide-(--wa-line) px-5 sm:px-8`}>
            {AUDIO_STICKER_GUIDE.map((section, i) => (
              <section key={section.id} id={section.id} className="scroll-mt-24 py-6">
                <h2 className="text-xl font-bold sm:text-2xl">{section.heading}</h2>
                {section.paragraphs.map((p) => (
                  <p key={p.slice(0, 40)} className="mt-3 leading-relaxed">
                    {p}
                  </p>
                ))}
                {section.steps && (
                  <ol className="mt-3 list-decimal space-y-2 ps-6 leading-relaxed marker:font-semibold marker:text-(--wa-accent)">
                    {section.steps.map((s) => (
                      <li key={s.slice(0, 40)}>{s}</li>
                    ))}
                  </ol>
                )}
                {section.points && (
                  <ul className="mt-3 list-disc space-y-2 ps-6 leading-relaxed marker:text-(--wa-accent)">
                    {section.points.map((s) => (
                      <li key={s.slice(0, 40)}>{s}</li>
                    ))}
                  </ul>
                )}
                {/* One ad in the middle of a long read, not one per section. */}
                {i === 3 && <AdSlot slot="toolMid" className="pt-8" label={dict.ads.label} />}
              </section>
            ))}
          </div>
        </article>

        <section id="faq" className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
          <h2 className="text-center text-xl font-bold sm:text-2xl">Questions people ask</h2>
          <div className={`${CARD} mt-6 divide-y divide-(--wa-line) overflow-hidden`}>
            {AUDIO_STICKER_FAQS.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-semibold marker:content-none hover:bg-(--wa-raised) [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <StickerIcon
                    name="more"
                    className="size-6 shrink-0 text-(--wa-muted) transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <p className="px-5 pb-4 text-(--wa-muted)">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-center text-sm text-(--wa-muted)">
            Sources:{" "}
            {AUDIO_STICKER_SOURCES.map((s, i) => (
              <span key={s.href}>
                {i > 0 && ", "}
                <a href={s.href} rel="noopener" target="_blank" className="underline hover:text-(--wa-ink)">
                  {s.label}
                </a>
              </span>
            ))}
          </p>
        </section>

        <NativeSlot slot="toolNative" className="px-4 pb-8" />

        <section className="mx-auto max-w-3xl px-4 pb-12 sm:pb-16">
          <h2 className="text-center text-lg font-bold">Save the whole video instead</h2>
          <ul className={`${CARD} mx-auto mt-4 max-w-xl divide-y divide-(--wa-line) overflow-hidden`}>
            {OTHER_TOOLS.map((tool) => (
              <li key={tool.href}>
                <Link
                  href={tool.href}
                  className="flex min-h-13 items-center justify-between gap-3 px-5 font-medium hover:bg-(--wa-raised)"
                >
                  {tool.label}
                  <StickerIcon name="next" className="size-5 shrink-0 text-(--wa-muted)" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <AdSlot slot="toolBottom" className="px-4 pb-10" label={dict.ads.label} />
      </main>
      <Footer />
    </>
  );
}
