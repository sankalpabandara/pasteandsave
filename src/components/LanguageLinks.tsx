"use client";

type Option = { locale: string; name: string; href: string };

/**
 * The same languages as the header menu, as plain links in the footer. The
 * menu only draws its links while it is open, so a search engine never sees
 * them; these are in the page from the start, and that is how the Spanish,
 * Portuguese and Indonesian pages get found by following a link.
 *
 * Choosing one stores it in the "lang" cookie before leaving, exactly like
 * the menu does, so the server keeps to it and does not send the visitor
 * back to the language of their country.
 */
export default function LanguageLinks({
  current,
  options,
  label,
}: {
  current: string;
  options: Option[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-sm">
      {options.map((o) =>
        o.locale === current ? (
          <span key={o.locale} lang={o.locale} aria-current="true" className="font-semibold text-neutral-900 dark:text-white">
            {o.name}
          </span>
        ) : (
          <a
            key={o.locale}
            href={o.href}
            lang={o.locale}
            hrefLang={o.locale}
            onClick={() => {
              document.cookie = `lang=${o.locale}; path=/; max-age=31536000; samesite=lax`;
            }}
            className="hover:text-neutral-900 dark:hover:text-white"
          >
            {o.name}
          </a>
        ),
      )}
    </nav>
  );
}
