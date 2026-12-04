import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import StickerMaker from "@/components/StickerMaker";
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
      <main>
        <section className="px-4 pb-14 pt-12 sm:pb-20 sm:pt-16">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="font-display text-3xl font-bold tracking-tight text-neutral-900 sm:text-5xl dark:text-white">
              {AUDIO_STICKER_HERO.h1}
            </h1>
            <p className="mx-auto mt-3 max-w-lg text-neutral-600 dark:text-neutral-400">
              {AUDIO_STICKER_HERO.tagline}
            </p>
          </div>
          <div className="mt-8">
            <StickerMaker text={downloaderText("en")} />
          </div>
          <div className="mx-auto mt-8 max-w-md px-4">
            <h2 className="text-center text-lg font-semibold text-neutral-900 dark:text-white">
              Make a WhatsApp audio sticker in {AUDIO_STICKER_QUICK_STEPS.length} steps
            </h2>
            <ol className="mt-4 space-y-2">
              {AUDIO_STICKER_QUICK_STEPS.map((step, i) => (
                <li key={step} className="flex items-baseline gap-3 text-neutral-700 dark:text-neutral-300">
                  <span className="w-5 shrink-0 text-end font-semibold tabular-nums text-violet-700 dark:text-violet-300">
                    {i + 1}.
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <AdSlot slot="toolTop" className="px-4 py-6" label={dict.ads.label} />

        <section id="steps" className="py-12 sm:py-16">
          <div className="mx-auto max-w-5xl px-4">
            <h2 className="font-display text-center text-xl font-bold sm:text-2xl dark:text-white">
              From clip to sticker in three steps
            </h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-3 sm:gap-6">
              {AUDIO_STICKER_STEPS.map((s, i) => (
                <div key={s.title} className="glass glass-hairline rounded-2xl p-6">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-violet-600 text-sm font-bold text-white">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-semibold dark:text-white">{s.title}</h3>
                  <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <article className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
          {AUDIO_STICKER_GUIDE.map((section, i) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 py-5">
              <h2 className="font-display text-xl font-bold text-neutral-900 sm:text-2xl dark:text-white">
                {section.heading}
              </h2>
              {section.paragraphs.map((p) => (
                <p key={p.slice(0, 40)} className="mt-3 leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {p}
                </p>
              ))}
              {section.steps && (
                <ol className="mt-3 list-decimal space-y-2 ps-6 leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {section.steps.map((s) => (
                    <li key={s.slice(0, 40)}>{s}</li>
                  ))}
                </ol>
              )}
              {section.points && (
                <ul className="mt-3 list-disc space-y-2 ps-6 leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {section.points.map((s) => (
                    <li key={s.slice(0, 40)}>{s}</li>
                  ))}
                </ul>
              )}
              {/* One ad in the middle of a long read, not one per section. */}
              {i === 3 && <AdSlot slot="toolMid" className="pt-8" label={dict.ads.label} />}
            </section>
          ))}
        </article>

        <section id="faq" className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
          <h2 className="font-display text-center text-xl font-bold sm:text-2xl dark:text-white">
            Questions people ask
          </h2>
          <div className="glass glass-hairline mt-6 divide-y divide-[var(--hairline)] overflow-hidden rounded-2xl">
            {AUDIO_STICKER_FAQS.map((f) => (
              <details key={f.q} className="group p-5 open:bg-white/40 dark:open:bg-white/5">
                <summary className="cursor-pointer list-none font-medium text-neutral-900 marker:content-none dark:text-white">
                  <span className="flex items-center justify-between gap-4">
                    {f.q}
                    <span className="text-neutral-400 transition group-open:rotate-45 dark:text-neutral-500">+</span>
                  </span>
                </summary>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            Sources:{" "}
            {AUDIO_STICKER_SOURCES.map((s, i) => (
              <span key={s.href}>
                {i > 0 && " · "}
                <a href={s.href} rel="noopener" target="_blank" className="underline hover:text-violet-700 dark:hover:text-violet-300">
                  {s.label}
                </a>
              </span>
            ))}
          </p>
        </section>

        <NativeSlot slot="toolNative" className="px-4 pb-8" />

        <section className="mx-auto max-w-5xl px-4 pb-12 sm:pb-16">
          <h2 className="font-display text-center text-lg font-bold dark:text-white">
            Save the whole video instead
          </h2>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {OTHER_TOOLS.map((tool) => (
              <Link
                key={tool.href}
                href={tool.href}
                className="glass glass-hairline rounded-full px-4 py-2 text-sm font-medium text-neutral-700 transition hover:text-violet-700 dark:text-neutral-300 dark:hover:text-violet-300"
              >
                {tool.label}
              </Link>
            ))}
          </div>
        </section>

        <AdSlot slot="toolBottom" className="px-4 pb-10" label={dict.ads.label} />
      </main>
      <Footer />
    </>
  );
}
