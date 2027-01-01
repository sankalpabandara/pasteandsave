"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { saveCampaign } from "@/components/admin/CampaignButtons";
import { CAMPAIGN_LANGS, CAMPAIGN_LANG_NAMES, EDITABLE_WORDS, type EditableWord } from "@/content/campaign";
import type { CAMPAIGN_LIMITS, CampaignSettings } from "@/lib/campaign-rules";

// The campaign's settings, folded away: most days only the switch is needed. A
// text that is the same as the approved one is saved as empty, so a later change
// of the approved text reaches the page.

type Texts = { caption: string; message: string; words: Record<string, Record<string, string>> };
type Numbers = keyof typeof CAMPAIGN_LIMITS;

const WORD_LABELS: Record<EditableWord, string> = {
  headline: "Heading",
  body: "Text",
  get: "Main button",
  skip: "Button for going on without sharing",
};
const NUMBER_LABELS: [Numbers, string][] = [
  ["accessDays", "Days somebody who is through is not asked again"],
  ["codeMinutes", "Minutes a code works"],
  ["codesPerVisit", "Codes one visit can get"],
  ["filmsPerPerson", "Films one person can get in a day"],
  ["filmsPerDay", "Films to everybody together in a day"],
];

/** A moment as a date and time field wants it, in this computer's time zone. */
function toField(ms: number | null): string {
  if (ms === null) return "";
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The settings with every text filled in, the way they are typed. */
function toForm(settings: CampaignSettings, texts: Texts) {
  return {
    ...settings,
    countries: settings.countries.join(", "),
    caption: settings.caption || texts.caption,
    message: settings.message || texts.message,
    words: Object.fromEntries(CAMPAIGN_LANGS.map((lang) => [lang, { ...texts.words[lang], ...settings.words[lang] }])),
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="border-t border-[var(--a-line)]">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">{title}</summary>
      <div className="grid gap-4 pb-5">{children}</div>
    </details>
  );
}

function Field({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      {note && <span className="block text-[0.8125rem] text-[var(--a-muted)]">{note}</span>}
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

export default function CampaignEditor({
  settings,
  texts,
  films,
  limits,
}: {
  settings: CampaignSettings;
  texts: Texts;
  films: string[];
  limits: typeof CAMPAIGN_LIMITS;
}) {
  const router = useRouter();
  const [form, setForm] = useState(() => toForm(settings, texts));
  const [saved, setSaved] = useState(() => JSON.stringify(toForm(settings, texts)));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = JSON.stringify(form) !== saved;
  const set = (next: Partial<typeof form>) => setForm((now) => ({ ...now, ...next }));

  // Leaving with something typed and not saved asks first.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  async function save() {
    const wrong = [...NUMBER_LABELS, ["version", "Version"] as const].find(
      ([name]) => !(form[name] >= limits[name][0] && form[name] <= limits[name][1]),
    );
    if (wrong) {
      const [least, most] = limits[wrong[0]];
      return setMessage({ ok: false, text: `Not saved. "${wrong[1]}" can be from ${least} to ${most}.` });
    }
    setSaving(true);
    const same = (typed: string, approved: string) => (typed.trim() === approved ? "" : typed);
    const error = await saveCampaign({
      settings: {
        ...form,
        countries: form.countries.split(/[\s,]+/).filter(Boolean),
        caption: same(form.caption, texts.caption),
        message: same(form.message, texts.message),
        words: Object.fromEntries(
          Object.entries(form.words).map(([lang, words]) => [
            lang,
            Object.fromEntries(Object.entries(words).map(([name, text]) => [name, same(text, texts.words[lang][name])])),
          ]),
        ),
      },
    });
    setMessage(error ? { ok: false, text: error } : { ok: true, text: "Saved. The page uses it from the next visit." });
    if (!error) {
      setSaved(JSON.stringify(form));
      router.refresh();
    }
    setSaving(false);
  }

  const date = (name: "from" | "until") => (
    <input
      type="datetime-local"
      className="a-field"
      value={toField(form[name])}
      onChange={(e) => set({ [name]: e.target.value ? new Date(e.target.value).getTime() : null })}
      suppressHydrationWarning
    />
  );
  const check = (name: "skip" | "referral", label: string, note: string) => (
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1" checked={form[name]} onChange={(e) => set({ [name]: e.target.checked })} />
      <span>
        <span className="font-medium">{label}</span>
        <span className="block text-[0.8125rem] text-[var(--a-muted)]">{note}</span>
      </span>
    </label>
  );

  return (
    <section className="a-panel mt-6 p-4 sm:p-5">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold">Settings</h2>
        <div className="flex items-center gap-3">
          {changed && !saving && <p className="text-[var(--a-watch)]">Not saved yet</p>}
          <button type="button" onClick={() => void save()} disabled={saving || !changed} className="a-button a-button-main">
            {saving ? "Saving" : "Save"}
          </button>
        </div>
      </div>
      <p role="status" className={`mt-2 mb-3 empty:hidden ${message?.ok ? "text-[var(--a-soft)]" : "text-[var(--a-problem)]"}`}>
        {message?.text}
      </p>

      <div className="mt-3">
        <Section title="Words on the page">
          {CAMPAIGN_LANGS.map((lang) => (
            <fieldset key={lang} className="grid gap-3">
              <legend className="mb-2 font-semibold">{CAMPAIGN_LANG_NAMES[lang]}</legend>
              {EDITABLE_WORDS.map((name) => {
                const edit = {
                  lang,
                  className: "a-field",
                  value: form.words[lang][name],
                  onChange: (e: { target: { value: string } }) =>
                    set({ words: { ...form.words, [lang]: { ...form.words[lang], [name]: e.target.value } } }),
                };
                return (
                  <Field key={name} label={WORD_LABELS[name]}>
                    {name === "body" ? <textarea rows={6} {...edit} /> : <input {...edit} />}
                  </Field>
                );
              })}
            </fieldset>
          ))}
          <p className="text-[0.8125rem] text-[var(--a-muted)]">An empty box brings back the approved text.</p>
        </Section>

        <Section title="What WhatsApp sends">
          <Field label="Film" note="Films come with the site. How to add one is in docs/sri-lanka-campaign.md.">
            <select className="a-field" value={form.film} onChange={(e) => set({ film: e.target.value })}>
              {[...new Set([form.film, ...films])].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </Field>
          <Field label="Caption under the film" note="{link} stands for the link below.">
            <textarea lang="si" rows={10} className="a-field" value={form.caption} onChange={(e) => set({ caption: e.target.value })} />
          </Field>
          <Field label="Link in the caption">
            <input className="a-field" spellCheck={false} value={form.link} onChange={(e) => set({ link: e.target.value.trim() })} />
          </Field>
          <Field label="Message after the film">
            <textarea lang="si" rows={14} className="a-field" value={form.message} onChange={(e) => set({ message: e.target.value })} />
          </Field>
        </Section>

        <Section title="Who and when">
          <Field label="Countries" note="Two letters each. People from anywhere else, and addresses we cannot place, get the normal page.">
            <input className="a-field" value={form.countries} onChange={(e) => set({ countries: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Begins" note="Empty: as soon as it is switched on.">
              {date("from")}
            </Field>
            <Field label="Ends" note="Empty: when it is switched off.">
              {date("until")}
            </Field>
          </div>
          {check("skip", "Offer going on without sharing", "The second button on every step. It also comes back by itself when our WhatsApp is not working.")}
          {check(
            "referral",
            "Count visits from shared captions",
            "Puts a random word behind the link in each caption. It says nothing about the person, and nobody needs such visits to go on.",
          )}
        </Section>

        <Section title="Limits and name">
          <div className="grid gap-4 sm:grid-cols-2">
            {NUMBER_LABELS.map(([name, label]) => (
              <Field key={name} label={label}>
                <input
                  type="number"
                  className="a-field"
                  min={limits[name][0]}
                  max={limits[name][1]}
                  value={form[name] || ""}
                  onChange={(e) => set({ [name]: Number(e.target.value) })}
                />
              </Field>
            ))}
          </div>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Field label="Name in the counts" note="A new name or version starts the counts again. Nobody is asked twice because of it.">
              <input className="a-field" spellCheck={false} value={form.id} onChange={(e) => set({ id: e.target.value.trim() })} />
            </Field>
            <Field label="Version">
              <input
                type="number"
                className="a-field"
                min={limits.version[0]}
                max={limits.version[1]}
                value={form.version || ""}
                onChange={(e) => set({ version: Number(e.target.value) })}
              />
            </Field>
          </div>
        </Section>
      </div>
    </section>
  );
}
