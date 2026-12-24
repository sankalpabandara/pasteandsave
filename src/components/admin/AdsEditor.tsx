"use client";

import { useCallback, useEffect, useState } from "react";
import { State } from "@/app/admin/ui";
import { AD_SLOTS, ADSTERRA_SIZES, type AdSlotKey } from "@/lib/ads";

// Where each slot actually appears, so a banner can be matched to the page
// without going and looking.
const SLOT_INFO: Record<AdSlotKey, { label: string; where: string }> = {
  homeTop: { label: "Home: above the fold", where: "Homepage, under the paste box" },
  homeMid: { label: "Home: mid page", where: "Homepage, between sections" },
  homeBottom: { label: "Home: footer area", where: "Homepage, above the footer" },
  toolTop: { label: "Tool page: top", where: "All platform pages, under the paste box" },
  toolMid: { label: "Tool page: mid", where: "All platform pages, between sections" },
  toolBottom: { label: "Tool page: bottom", where: "All platform pages, above the footer" },
  extensionTop: { label: "Extension page: top", where: "The /extension page, under the hero" },
  extensionBottom: { label: "Extension page: bottom", where: "The /extension page, above the footer" },
  downloadWait: {
    label: "While a file is being prepared",
    where: "Next to the Save buttons, for as long as the server is working",
  },
  stickyBottom: {
    label: "Bottom edge on phones",
    where: "Follows the visitor down every public page, with a close button",
  },
  railLeft: {
    label: "Left side rail",
    where: "In the empty margin on screens 1440px and wider",
  },
  railRight: {
    label: "Right side rail",
    where: "In the empty margin on screens 1440px and wider",
  },
};

const ORDER = Object.keys(SLOT_INFO) as AdSlotKey[];

type AdsterraView = Partial<Record<string, { key: string; src: string }>>;
type SettingsView = {
  snippets?: Record<string, string>;
  adsterra?: AdsterraView;
  socialBar?: string;
  popunder?: string;
  native?: string;
  gaId?: string;
};

/** The formats that are one pasted code each, in the order they are shown. */
const CODE_FIELDS = [
  {
    key: "socialBar",
    id: "social-bar",
    title: "Social Bar",
    needsKey: false,
    text: "Small notice style ads at the edge of the screen, on every public page. Loads after the page has finished loading, never in the admin area and never for a signed in admin.",
  },
  {
    key: "native",
    id: "native-banner",
    title: "Native Banner",
    needsKey: true,
    text: "A row of small picture ads that sits in the page: home page above the questions, tool pages after the questions, the end of every blog post, and beside the Save buttons while a file is being made.",
  },
  {
    key: "popunder",
    id: "popunder",
    title: "Popunder",
    needsKey: false,
    text: "Opens the advertiser in a background tab. Loaded only once a visitor has formats in front of them, so it answers the click on Save rather than a click on the way in. Adsterra decides how often one visitor sees it.",
  },
] as const;

// Only formats this Adsterra account can actually create are listed. The
// account offers no Interstitial and no In-Page Push (checked 2026-12-12; the
// Social Bar covers in-page push), so a box for either could only ever sit
// empty. The page still knows how to load them, so if Adsterra ever adds them
// the box comes back by adding an entry here and to CODES in the admin API.

type CodeKey = (typeof CODE_FIELDS)[number]["key"];
const EMPTY_CODES: Record<CodeKey, string> = {
  socialBar: "",
  native: "",
  popunder: "",
};

function codesFrom(d: SettingsView): Record<CodeKey, string> {
  const out = { ...EMPTY_CODES };
  for (const { key } of CODE_FIELDS) out[key] = d[key] ?? "";
  return out;
}

/** The same settings give the same text, whatever order they came in. Empty boxes count as absent. */
function fingerprint(v: { snippets: Record<string, string>; codes: Record<string, string>; gaId: string }): string {
  const tidy = (o: Record<string, string>) =>
    Object.entries(o)
      .filter(([, value]) => value.trim())
      .sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([tidy(v.snippets), tidy(v.codes), v.gaId.trim()]);
}

export default function AdsEditor() {
  const [snippets, setSnippets] = useState<Record<string, string>>({});
  const [adsterra, setAdsterra] = useState<AdsterraView>({});
  // Shown as the saved script address; paste a whole code over it to replace
  // it, or clear the box to turn that format off.
  const [codes, setCodes] = useState<Record<CodeKey, string>>(EMPTY_CODES);
  const [saved, setSaved] = useState<Record<CodeKey, string>>(EMPTY_CODES);
  const setCode = (key: CodeKey, value: string) =>
    setCodes((prev) => ({ ...prev, [key]: value }));
  const [gaId, setGaId] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  // What the server holds, to tell when there is something to save.
  const [onServer, setOnServer] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const show = useCallback((d: SettingsView) => {
    const next = { snippets: d.snippets ?? {}, codes: codesFrom(d), gaId: d.gaId ?? "" };
    setSnippets(next.snippets);
    setAdsterra(d.adsterra ?? {});
    setCodes(next.codes);
    setSaved(next.codes);
    setGaId(next.gaId);
    setOnServer(fingerprint(next));
  }, []);

  // A failed load has to stay a failure. It used to be shown as a form with
  // every box empty, and an empty box means off: pressing Save on it would
  // have removed every code the site earns from.
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ads", { cache: "no-store" });
      if (!res.ok) throw new Error();
      show((await res.json()) as SettingsView);
      setState("ready");
    } catch {
      setState("failed");
    }
  }, [show]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);

  const changed = state === "ready" && fingerprint({ snippets, codes, gaId }) !== onServer;

  // Leaving with something typed and not saved asks first.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      // The banner codes are not sent, so saving here never touches them.
      const res = await fetch("/api/admin/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snippets, gaId, codes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({
          ok: false,
          text:
            res.status === 401
              ? "Not saved, because you have been signed out. Sign in again in another tab, then press Save here."
              : `Not saved. ${data.error ?? "Try again."}`,
        });
        return;
      }
      show(data as SettingsView);
      setMessage({
        ok: true,
        text: "Saved. The site uses it from the next page load.",
      });
    } catch {
      setMessage({ ok: false, text: "Not saved. The server did not answer. Try again." });
    } finally {
      setSaving(false);
    }
  }

  if (state === "loading") return <p className="mt-6 text-[var(--a-muted)]">Loading the saved codes.</p>;
  if (state === "failed") {
    return (
      <div className="a-panel mt-6 p-4">
        <p>
          <State kind="problem">The saved codes could not be loaded, so they are not shown here. The ads on the site are not affected.</State>
        </p>
        <button type="button" onClick={() => void load()} className="a-button mt-3">
          Try again
        </button>
      </div>
    );
  }

  const live = ADSTERRA_SIZES.filter((s) => adsterra[s]);
  const has = (size?: string) => Boolean(size && adsterra[size]);

  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[75ch] text-[var(--a-soft)]">
          Banners come from Adsterra. {live.length} of {ADSTERRA_SIZES.length} banner sizes have a code
          {live.length ? `: ${live.join(", ")}` : ""}. A place whose size has no code shows nothing.
        </p>
        <div className="flex items-center gap-3">
          {changed && !saving && <p className="text-[var(--a-watch)]">Not saved yet</p>}
          <button type="button" onClick={save} disabled={saving || !changed} className="a-button a-button-main">
            {saving ? "Saving" : "Save"}
          </button>
        </div>
      </div>

      <p
        role="status"
        className={`mt-3 empty:hidden ${message?.ok ? "text-[var(--a-soft)]" : "text-[var(--a-problem)]"}`}
      >
        {message?.text}
      </p>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {CODE_FIELDS.map((f) => (
          <div
            key={f.id}
            className="a-panel p-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={f.id} className="font-semibold">
                Adsterra {f.title} code
              </label>
              <State kind={saved[f.key] ? "good" : "off"}>{saved[f.key] ? "On" : "Off"}</State>
            </div>
            <p className="mt-1 text-[0.8125rem] text-[var(--a-muted)]">{f.text}</p>
            <textarea
              id={f.id}
              value={codes[f.key]}
              onChange={(e) => setCode(f.key, e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder={`Paste the whole ${f.title} code from Adsterra here`}
              className="a-field mt-2 font-mono text-xs"
            />
            <p className="mt-1 text-[0.8125rem] text-[var(--a-muted)]">
              Clear the box and save to turn it off.
            </p>
          </div>
        ))}
      </div>

      <div className="a-panel mt-4 p-4">
        <label
          htmlFor="ga-id"
          className="block font-semibold"
        >
          Google Analytics measurement id
        </label>
        <p className="mt-1 text-[0.8125rem] text-[var(--a-muted)]">
          From GA4, Admin, Data streams, your web stream. Looks like
          <span className="font-mono"> G-ABC1234XYZ</span>. Saving it turns
          tracking on across the site immediately. Leave empty to turn it off.
        </p>
        <input
          id="ga-id"
          value={gaId}
          onChange={(e) => setGaId(e.target.value)}
          placeholder="G-ABC1234XYZ"
          spellCheck={false}
          className="a-field mt-2 max-w-60 font-mono"
        />
      </div>

      <div className="a-panel mt-4 overflow-x-auto p-4">
        <table className="a-table min-w-[640px]">
          <thead>
            <tr>
              <th>Placement</th>
              <th>Adsterra banner</th>
              <th>Or another network&apos;s code</th>
            </tr>
          </thead>
          <tbody>
            {ORDER.map((key) => {
              const cfg = AD_SLOTS[key] as {
                banner: string;
                bannerMobile?: string;
                bannerTablet?: string;
                bannerShort?: string;
              };
              const info = SLOT_INFO[key];
              const sizes = [
                {
                  size: cfg.banner,
                  where: cfg.bannerShort
                    ? "windows 700px tall or more"
                    : cfg.bannerMobile
                      ? "computers"
                      : "all screens",
                },
                ...(cfg.bannerTablet ? [{ size: cfg.bannerTablet, where: "tablets" }] : []),
                ...(cfg.bannerMobile ? [{ size: cfg.bannerMobile, where: "phones" }] : []),
                ...(cfg.bannerShort ? [{ size: cfg.bannerShort, where: "shorter windows" }] : []),
              ];
              return (
                <tr key={key}>
                  <td>
                    <p className="font-medium">
                      {info.label}
                    </p>
                    <p className="text-[0.8125rem] text-[var(--a-muted)]">{info.where}</p>
                  </td>
                  <td>
                    <ul className="space-y-1">
                      {sizes.map(({ size, where }) => (
                        <li key={size} className="text-[0.8125rem] text-[var(--a-soft)]">
                          <span className="font-mono font-semibold">{size}</span> on {where}:{" "}
                          <span
                            className={
                              has(size)
                                ? "font-medium"
                                : "font-medium text-[var(--a-problem)]"
                            }
                          >
                            {has(size) ? "on" : "no code"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td>
                    <textarea
                      value={snippets[key] ?? ""}
                      onChange={(e) =>
                        setSnippets((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      rows={2}
                      spellCheck={false}
                      placeholder="Leave empty to show the Adsterra banner"
                      aria-label={`Other network code for ${info.label}`}
                      className="a-field min-w-[240px] font-mono text-xs"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <details className="a-panel mt-4 p-4 text-[var(--a-soft)]">
        <summary className="cursor-pointer font-medium text-[var(--a-ink)]">
          How to change the Adsterra codes
        </summary>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5">
          <li>
            In Adsterra, open Websites, then the site, and get the code of a Banner
            unit for each size: 728x90, 468x60, 320x50, 300x250, 160x600 and 160x300.
          </li>
          <li>
            In each code, copy the address in the second script tag, the one after
            <span className="font-mono"> src=</span>. It ends in the unit&apos;s key, or
            in <span className="font-mono">/invoke.js</span> for codes without anti
            adblock.
          </li>
          <li>
            On the server, in <span className="font-mono">/opt/pasteandsave</span>, run
            <span className="mt-1 block font-mono text-xs">
              node ops/set-adsterra.mjs 728x90=&lt;address&gt; 468x60=&lt;address&gt;
              160x300=&lt;address&gt;
            </span>
            then <span className="font-mono">pm2 restart pasteandsave --update-env</span>.
            The script also lets the banner&apos;s domain through the content policy, so
            the banner is not blocked by the browser.
          </li>
        </ol>
        <p className="mt-3 font-medium text-[var(--a-ink)]">
          Trying a different ad network
        </p>
        <p className="mt-1">
          Paste that network&apos;s embed code into the right hand column. A slot with
          code there shows it instead of its Adsterra banner, without a deploy. The
          network&apos;s domains need adding to{" "}
          <span className="font-mono">AD_NETWORK_DOMAINS</span> in{" "}
          <span className="font-mono">.env.local</span> first, then a restart.
          Without that the ad is blocked and the slot simply looks empty, which is
          hard to tell from a network that is not filling.
        </p>
      </details>
    </section>
  );
}
