import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import JsonLd from "@/components/JsonLd";
import StatusCampaign, { CampaignVisitor } from "@/components/StatusCampaign";
import StatusVideoMaker from "@/components/StatusVideoMaker";
import AdSlot from "@/components/ads/AdSlot";
import NativeSlot from "@/components/ads/NativeSlot";
import { AUDIO_STICKER_PATH } from "@/content/audio-sticker-guide";
import {
  STATUS_VIDEO_FAQS,
  STATUS_VIDEO_GUIDE,
  STATUS_VIDEO_HERO,
  STATUS_VIDEO_META,
  STATUS_VIDEO_PATH,
  STATUS_VIDEO_STEPS,
} from "@/content/status-video-guide";
import { getDict } from "@/i18n";
import { agentAlternate } from "@/i18n/meta";
import { VISIT_COOKIE, campaignGate, campaignPanel, newPass, previewKind } from "@/lib/campaign";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// Rendered per request like the other tool pages, so the ad codes in the
// markup are the ones saved in the admin panel now, not at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: STATUS_VIDEO_META.title,
  description: STATUS_VIDEO_META.description,
  keywords: STATUS_VIDEO_META.keywords,
  // English only for now, so it names no other languages.
  alternates: { canonical: STATUS_VIDEO_PATH, types: agentAlternate(STATUS_VIDEO_PATH) },
  openGraph: {
    title: STATUS_VIDEO_META.title,
    description: STATUS_VIDEO_META.description,
    url: STATUS_VIDEO_PATH,
    siteName: SITE_NAME,
    type: "website",
  },
  twitter: { card: "summary_large_image", title: STATUS_VIDEO_META.title, description: STATUS_VIDEO_META.description },
};

const RELATED = [
  { href: AUDIO_STICKER_PATH, label: "WhatsApp audio stickers" },
  { href: "/instagram-video-downloader", label: "Instagram downloader" },
  { href: "/tiktok-video-downloader", label: "TikTok downloader" },
  { href: "/facebook-video-downloader", label: "Facebook downloader" },
];

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function Page({ searchParams }: Props) {
  const { preview: token, r: word } = await searchParams;
  const asker = { headers: await headers(), cookies: await cookies() };
  const { settings, because } = await campaignGate(asker);
  const preview = previewKind(token);
  // While the campaign runs, its lock takes the place of the compressor for the
  // people it is for, and the page does not hold the compressor at all.
  const panel = preview || because === null ? await campaignPanel(asker, settings, preview && { token: String(token), kind: preview }) : null;

  const label = getDict("en").ads.label;
  const base = SITE_URL.replace(/\/$/, "");
  const pageUrl = `${base}${STATUS_VIDEO_PATH}`;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "@id": `${pageUrl}#app`,
      name: `${SITE_NAME} ${STATUS_VIDEO_HERO.h1}`,
      url: pageUrl,
      inLanguage: "en",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      browserRequirements: "Needs a new version of Chrome, Edge or Safari",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: STATUS_VIDEO_META.description,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: STATUS_VIDEO_FAQS.map((f) => ({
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
        { "@type": "ListItem", position: 2, name: STATUS_VIDEO_HERO.h1, item: pageUrl },
      ],
    },
  ];

  const hero = (
    <div className="mx-auto max-w-2xl px-4 text-center">
      <h1 className="font-display text-balance text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl dark:text-white">
        {STATUS_VIDEO_HERO.h1}
      </h1>
      <p className="mx-auto mt-3 max-w-lg text-neutral-600 dark:text-neutral-400">{STATUS_VIDEO_HERO.tagline}</p>
    </div>
  );

  return (
    <>
      {jsonLd.map((data, i) => (
        <JsonLd key={i} data={data} />
      ))}
      <Header path={STATUS_VIDEO_PATH} />
      <main>
        {panel ? (
          <StatusCampaign {...panel} name={STATUS_VIDEO_HERO.h1} hero={hero} />
        ) : (
          <section className="pb-12 pt-8 sm:pb-16 sm:pt-12">
            {hero}
            <div className="mt-7">
              <StatusVideoMaker pass={newPass()} count={because === "access" && asker.cookies.has(VISIT_COOKIE)} />
            </div>
          </section>
        )}
        {settings.referral && typeof word === "string" && <CampaignVisitor word={word} />}

        <AdSlot slot="toolTop" className="px-4 py-6" label={label} />

        <section id="steps" className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
          <h2 className="font-display text-center text-xl font-bold sm:text-2xl dark:text-white">How it works</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-3 sm:gap-6">
            {STATUS_VIDEO_STEPS.map((s, i) => (
              <li key={s.title} className="glass glass-hairline rounded-2xl p-6">
                <h3 className="font-semibold dark:text-white">
                  {i + 1}. {s.title}
                </h3>
                <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <article className="mx-auto max-w-3xl px-4">
          <div className="glass glass-hairline divide-y divide-(--hairline) rounded-2xl px-5 sm:px-8">
            {STATUS_VIDEO_GUIDE.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-24 py-6">
                <h2 className="font-display text-xl font-bold dark:text-white">{section.heading}</h2>
                {section.paragraphs.map((p) => (
                  <p key={p} className="mt-3 leading-relaxed text-neutral-700 dark:text-neutral-300">
                    {p}
                  </p>
                ))}
                {section.steps && (
                  <ol className="mt-3 list-decimal space-y-2 ps-6 text-neutral-700 dark:text-neutral-300">
                    {section.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                )}
                {section.points && (
                  <ul className="mt-3 list-disc space-y-2 ps-6 text-neutral-700 dark:text-neutral-300">
                    {section.points.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </article>

        <AdSlot slot="toolMid" className="px-4 py-8" label={label} />

        <section id="faq" className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
          <h2 className="font-display text-center text-xl font-bold sm:text-2xl dark:text-white">Questions people ask</h2>
          <div className="glass glass-hairline mt-6 divide-y divide-(--hairline) overflow-hidden rounded-2xl">
            {STATUS_VIDEO_FAQS.map((f) => (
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
        </section>

        <NativeSlot slot="toolNative" className="px-4 pb-8" />

        <section className="mx-auto max-w-3xl px-4 pb-12 sm:pb-16">
          <h2 className="font-display text-center text-lg font-bold dark:text-white">Other tools</h2>
          <ul className="glass glass-hairline mt-4 divide-y divide-(--hairline) overflow-hidden rounded-2xl">
            {RELATED.map((tool) => (
              <li key={tool.href}>
                <Link
                  href={tool.href}
                  className="flex min-h-12 items-center px-5 font-medium text-neutral-800 hover:text-violet-700 dark:text-neutral-200 dark:hover:text-violet-300"
                >
                  {tool.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <AdSlot slot="toolBottom" className="px-4 pb-10" label={label} />
      </main>
      <Footer path={STATUS_VIDEO_PATH} />
    </>
  );
}
