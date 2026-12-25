import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { TOOLS_ADDRESS, TOOLS_COPY, TOOLS_PAGE, TOOL_LIST } from "@/content/assistant-tools";
import { agentAlternate } from "@/i18n/meta";

// Served fresh like the other pages: the proxy puts a new nonce on every one.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "PasteAndSave tools for AI assistants",
  description: TOOLS_COPY.description,
  alternates: { canonical: TOOLS_PAGE, types: agentAlternate("/assistant-tools") },
};

const H2 = "font-display text-xl font-bold text-neutral-900 sm:text-2xl dark:text-white";
const BODY = "mt-3 text-neutral-600 dark:text-neutral-400";

export default function AssistantToolsPage() {
  const c = TOOLS_COPY;
  return (
    <>
      <Header />
      <main className="mx-auto max-w-3xl space-y-10 px-4 pb-16 pt-10 sm:pt-16">
        <section>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-neutral-900 sm:text-5xl dark:text-white">
            {c.heading}
          </h1>
          <p className="mt-5 text-neutral-600 dark:text-neutral-400">{c.intro[0]}</p>
          <p className="mt-4 text-neutral-600 dark:text-neutral-400">
            {c.intro[1]} To save a video, paste its link on the{" "}
            <Link href="/" className="underline">
              home page
            </Link>
            .
          </p>
        </section>

        <section>
          <h2 className={H2}>The address</h2>
          <p className="mt-3 break-all border-y border-black/10 py-3 font-mono text-base text-neutral-900 dark:border-white/15 dark:text-white">
            {TOOLS_ADDRESS}
          </p>
          <p className={BODY}>{c.address}</p>
        </section>

        <section>
          <h2 className={H2}>How to add it to Claude</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-neutral-600 dark:text-neutral-400">
            {c.claudeSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className={BODY}>{c.claudeNote}</p>
          <p className={BODY}>{c.others}</p>
        </section>

        <section>
          <h2 className={H2}>What you can ask</h2>
          <dl className="mt-3 divide-y divide-black/10 dark:divide-white/15">
            {TOOL_LIST.map((t) => (
              <div key={t.name} className="py-4">
                <dt className="font-semibold text-neutral-900 dark:text-white">{t.ask}</dt>
                <dd className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                  {t.description}
                  <span className="mt-1 block text-neutral-500 dark:text-neutral-400">
                    Tool name: <code className="break-all font-mono">{t.name}</code>
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2 className={H2}>Limits</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-neutral-600 dark:text-neutral-400">
            {c.limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className={H2}>What we keep</h2>
          {c.privacy.map((p) => (
            <p key={p} className={BODY}>
              {p}
            </p>
          ))}
          <p className={BODY}>
            <Link href="/privacy" className="underline">
              Read the privacy policy
            </Link>
          </p>
        </section>

        <section>
          <h2 className={H2}>If something goes wrong</h2>
          <dl className="mt-3 space-y-3">
            {c.problems.map((p) => (
              <div key={p.sign}>
                <dt className="font-semibold text-neutral-900 dark:text-white">{p.sign}</dt>
                <dd className="text-neutral-600 dark:text-neutral-400">{p.fix}</dd>
              </div>
            ))}
          </dl>
          <p className={BODY}>
            For anything else, including a security problem, write to{" "}
            <Link href="/privacy#contact" className="underline">
              the address on the privacy page
            </Link>
            .
          </p>
        </section>
      </main>
      <Footer />
    </>
  );
}
