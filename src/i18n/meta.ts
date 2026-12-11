import { LOCALES, localePath, type Locale } from "@/lib/i18n";
import { agentPath } from "@/lib/negotiate";

/**
 * Points a page at its Markdown version, as <link rel="alternate"
 * type="text/markdown">, so an agent that reads the head finds it and a
 * person inspecting the page can see it exists.
 */
export function agentAlternate(path: string, locale: Locale = "en") {
  return { "text/markdown": agentPath(localePath(locale, path)) };
}

/**
 * A page's own address plus its address in every language (hreflang), so a
 * search engine shows each searcher the version in their language and treats
 * them as one page rather than as copies. x-default is the English page,
 * where a visitor with no matching language lands.
 */
export function languageAlternates(path: string, locale: Locale) {
  return {
    canonical: localePath(locale, path),
    types: agentAlternate(path, locale),
    languages: {
      ...Object.fromEntries(LOCALES.map((l) => [l, localePath(l, path)])),
      "x-default": path,
    },
  };
}
