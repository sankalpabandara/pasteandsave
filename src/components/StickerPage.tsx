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
import { CARD, NUMBER } from "@/components/sticker-styles";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { downloaderText, getDict } from "@/i18n";
import { agentAlternate } from "@/i18n/meta";
import type { GuideSection } from "@/content/audio-sticker-guide";

// The sound sticker pages share one layout: the tool, a few quick steps, the
// guide, the questions. Two pages use it, each with its own words, so each can
// answer its own search (/whatsapp-audio-sticker-maker and
// /whatsapp-voice-sticker-maker). The words live in src/content.

export type StickerPageContent = {
  path: string;
  meta: { title: string; description: string; keywords: string[] };
  hero: { h1: string; tagline: string };
  /** "Make a WhatsApp audio sticker", followed by " in 6 steps". */
  quickLead: string;
  quickSteps: string[];
  stepsHeading: string;
  steps: { title: string; body: string }[];
  /** The name of the HowTo in the page's structured data. */
  howToName: string;
  /** What the tool does, for the structured data. */
  features: string[];
  guide: GuideSection[];
  faqs: { q: string; a: string }[];
  sources?: { label: string; href: string }[];
  /** The other sticker tool, linked so each page leads to the other. */
  sibling: { href: string; label: string; blurb: string };
  /** Opens the tool with Your voice selected. */
  initialSound?: "original" | "dub";
};

/** The search snippet and share card words for a sticker page. */
export function stickerMetadata(c: StickerPageContent): Metadata {
  return {
    title: c.meta.title,
    description: c.meta.description,
    keywords: c.meta.keywords,
    // English only for now, so it names no other languages.
    alternates: { canonical: c.path, types: agentAlternate(c.path) },
    openGraph: {
      title: c.meta.title,
      description: c.meta.description,
      url: c.path,
      siteName: SITE_NAME,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: c.meta.title,
      description: c.meta.description,
    },
  };
}

const OTHER_TOOLS = [
  { href: "/whatsapp-status-video-compressor", label: "WhatsApp Status video compressor" },
  { href: "/tiktok-video-downloader", label: "TikTok downloader" },
  { href: "/instagram-video-downloader", label: "Instagram downloader" },
  { href: "/facebook-video-downloader", label: "Facebook downloader" },
  { href: "/youtube-video-downloader", label: "YouTube downloader" },
  { href: "/video-to-mp3-converter", label: "Video to MP3" },
];

export default function StickerPage({ content: c }: { content: StickerPageContent }) {
  const dict = getDict("en");
  const base = SITE_URL.replace(/\/$/, "");
  const pageUrl = `${base}${c.path}`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "@id": `${pageUrl}#app`,
      name: `${SITE_NAME} ${c.hero.h1}`,
      url: pageUrl,
      inLanguage: "en",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      browserRequirements: "Needs a browser with JavaScript",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: c.meta.description,
      featureList: c.features,
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: c.howToName,
      totalTime: "PT2M",
      tool: [{ "@type": "HowToTool", name: "A phone or computer with a browser" }],
      step: c.steps.map((s, i) => ({
        "@type": "HowToStep",
        position: i + 1,
        name: s.title,
        text: s.body,
        url: `${pageUrl}#steps`,
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: c.faqs.map((f) => ({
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
        { "@type": "ListItem", position: 2, name: c.hero.h1, item: pageUrl },
      ],
    },
  ];

  return (
    <>
      {jsonLd.map((data, i) => (
        <JsonLd key={i} data={data} />
      ))}
      <Header path={c.path} />
      {/* .wa dresses this page, and only this page, in WhatsApp's colours
          (see globals.css). */}
      <main className="wa">
        <section className="pb-10 pt-8 sm:pb-14 sm:pt-12">
          <div className="mx-auto max-w-xl px-4 text-center">
            <h1 className="text-balance text-[1.75rem] font-bold leading-tight sm:text-4xl">{c.hero.h1}</h1>
            <p className="mt-2 text-(--wa-muted) sm:text-lg">{c.hero.tagline}</p>
          </div>
          <div className="mt-6">
            <StickerMaker text={downloaderText("en")} initialSound={c.initialSound} />
          </div>
          <div className="mx-auto mt-4 max-w-xl px-4">
            <div className={`${CARD} p-4 sm:p-5`}>
              <h2 className="text-balance text-lg font-bold">
                {c.quickLead} in {c.quickSteps.length} steps
              </h2>
              <ol className="mt-2 divide-y divide-(--wa-line)">
                {c.quickSteps.map((step, i) => (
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
            <h2 className="text-center text-xl font-bold sm:text-2xl">{c.stepsHeading}</h2>
            <div className="mt-6 grid items-start gap-4 md:grid-cols-2 md:gap-6">
              <ol className={`${CARD} divide-y divide-(--wa-line) px-4 sm:px-5`}>
                {c.steps.map((s, i) => (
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
            {c.guide.map((section, i) => (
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
            {c.faqs.map((f) => (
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
          {c.sources && c.sources.length > 0 && (
            <p className="mt-6 text-center text-sm text-(--wa-muted)">
              Sources:{" "}
              {c.sources.map((s, i) => (
                <span key={s.href}>
                  {i > 0 && ", "}
                  <a href={s.href} rel="noopener" target="_blank" className="underline hover:text-(--wa-ink)">
                    {s.label}
                  </a>
                </span>
              ))}
            </p>
          )}
        </section>

        <NativeSlot slot="toolNative" className="px-4 pb-8" />

        <section className="mx-auto max-w-3xl px-4 pb-6">
          <h2 className="text-center text-lg font-bold">Related sticker tool</h2>
          <Link
            href={c.sibling.href}
            className={`${CARD} mx-auto mt-4 flex min-h-16 max-w-xl items-center justify-between gap-3 px-5 py-3 hover:bg-(--wa-raised)`}
          >
            <span className="min-w-0">
              <span className="block font-semibold">{c.sibling.label}</span>
              <span className="mt-0.5 block text-sm text-(--wa-muted)">{c.sibling.blurb}</span>
            </span>
            <StickerIcon name="next" className="size-5 shrink-0 text-(--wa-muted)" />
          </Link>
        </section>

        <section className="mx-auto max-w-3xl px-4 pb-12 sm:pb-16">
          <h2 className="text-center text-lg font-bold">More video tools</h2>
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
      <Footer path={c.path} />
    </>
  );
}
