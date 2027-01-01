"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Saves something about the campaign. Gives back what went wrong, or null. */
export async function saveCampaign(body: object): Promise<string | null> {
  try {
    const res = await fetch("/api/admin/campaign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    if (res.status === 401) return "Not saved, because you have been signed out. Sign in again in another tab, then try here once more.";
    return `Not saved. ${(await res.json().catch(() => ({}))).error ?? "Try again."}`;
  } catch {
    return "Not saved. The server did not answer. Try again.";
  }
}

/** Switches the campaign on or off for everybody, at once. */
export function Switch({ on }: { on: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function turn() {
    setBusy(true);
    setError(await saveCampaign({ on: !on }));
    router.refresh();
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy} onClick={() => void turn()} className={`a-button ${on ? "" : "a-button-main"}`}>
        {on ? "Switch off" : "Switch on"}
      </button>
      <span role="status" className="text-[var(--a-problem)] empty:hidden">
        {error}
      </span>
    </div>
  );
}

export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="min-h-9 text-[var(--a-accent)] underline underline-offset-3"
      onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy the link"}</span>
    </button>
  );
}
