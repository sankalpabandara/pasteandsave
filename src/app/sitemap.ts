import type { MetadataRoute } from "next";
import { TOOL_PAGES } from "@/lib/seo-pages";
import { SITE_URL } from "@/lib/site";
import { POSTS, postImages } from "@/lib/blog";
import { LOCALES, isTranslatedPath, localePath } from "@/lib/i18n";

const base = SITE_URL.replace(/\/$/, "");

/**
 * When each kind of page last changed in a way a reader would notice. These
 * are real dates, not the time of the build: a date that moves on every
 * deploy tells Google every page changed every time, and it stops trusting
 * the field for the whole site. Change a date here when the page's content
 * changes, not when code around it does.
 */
const CHANGED = {
  home: new Date("2026-12-04T00:00:00Z"),
  tools: new Date("2026-11-29T00:00:00Z"),
  // The Spanish, Portuguese and Indonesian Facebook pages came after the English one.
  facebookTranslations: new Date("2026-12-31T00:00:00Z"),
  stickers: new Date("2026-12-09T00:00:00Z"),
  statusVideo: new Date("2027-01-01T00:00:00Z"),
  extension: new Date("2026-11-28T00:00:00Z"),
  supportedSites: new Date("2026-11-28T00:00:00Z"),
  // The day the page was added. Its numbers move every day, but this date is only
  // for what the page is: change it when the page's wording or method changes.
  status: new Date("2026-12-24T00:00:00Z"),
  assistantTools: new Date("2026-12-24T00:00:00Z"),
  terms: new Date("2026-11-25T00:00:00Z"),
  privacy: new Date("2027-01-01T00:00:00Z"),
};

/** Every language's address for a translated page, so each is listed and linked to the others. */
function languages(path: string): Record<string, string> {
  return Object.fromEntries(LOCALES.map((l) => [l, `${base}${localePath(l, path)}`]));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: {
    path: string;
    priority: number;
    changeFrequency: "daily" | "weekly" | "monthly" | "yearly";
    lastModified: Date;
    images?: string[];
  }[] = [
    { path: "/", priority: 1, changeFrequency: "weekly", lastModified: CHANGED.home },
    ...TOOL_PAGES.map((t) => ({
      path: `/${t.slug}`,
      priority: 0.9,
      changeFrequency: "weekly" as const,
      lastModified: CHANGED.tools,
    })),
    { path: "/whatsapp-audio-sticker-maker", priority: 0.9, changeFrequency: "weekly", lastModified: CHANGED.stickers },
    { path: "/whatsapp-voice-sticker-maker", priority: 0.9, changeFrequency: "weekly", lastModified: CHANGED.stickers },
    { path: "/whatsapp-status-video-compressor", priority: 0.9, changeFrequency: "weekly", lastModified: CHANGED.statusVideo },
    {
      path: "/blog",
      priority: 0.8,
      changeFrequency: "weekly",
      lastModified: new Date(Math.max(...POSTS.map((p) => Date.parse(p.updated)))),
    },
    ...POSTS.map((p) => ({
      path: `/blog/${p.slug}`,
      priority: 0.7,
      changeFrequency: "monthly" as const,
      lastModified: new Date(p.updated),
      images: postImages(p).map((img) => `${base}${img.src}`),
    })),
    { path: "/extension", priority: 0.8, changeFrequency: "monthly", lastModified: CHANGED.extension },
    { path: "/supported-sites", priority: 0.8, changeFrequency: "monthly", lastModified: CHANGED.supportedSites },
    { path: "/status", priority: 0.6, changeFrequency: "daily", lastModified: CHANGED.status },
    { path: "/assistant-tools", priority: 0.4, changeFrequency: "monthly", lastModified: CHANGED.assistantTools },
    { path: "/terms", priority: 0.2, changeFrequency: "yearly", lastModified: CHANGED.terms },
    { path: "/privacy", priority: 0.2, changeFrequency: "yearly", lastModified: CHANGED.privacy },
  ];

  const changedIn = (l: string, path: string, date: Date) =>
    l !== "en" && path === "/facebook-video-downloader" ? CHANGED.facebookTranslations : date;

  return pages.flatMap(({ path, priority, changeFrequency, lastModified, images }) => {
    if (!isTranslatedPath(path)) {
      return [{ url: path === "/" ? SITE_URL : `${base}${path}`, lastModified, changeFrequency, priority, images }];
    }
    const alternates = { languages: languages(path) };
    return LOCALES.map((l) => ({
      url: l === "en" && path === "/" ? SITE_URL : `${base}${localePath(l, path)}`,
      lastModified: changedIn(l, path, lastModified),
      changeFrequency,
      priority: l === "en" ? priority : Math.max(0.1, priority - 0.1),
      alternates,
      images,
    }));
  });
}
