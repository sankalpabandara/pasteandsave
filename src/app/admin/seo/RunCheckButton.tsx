"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type State = { kind: "ready" | "busy" } | { kind: "done" | "failed"; text: string };

export default function RunCheckButton() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "ready" });

  async function run() {
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/admin/seo-report", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; summary?: string };
      if (!res.ok) {
        setState({
          kind: "failed",
          text: res.status === 401 ? "You have been signed out. Sign in again and retry." : (data.error ?? "The check did not finish."),
        });
        return;
      }
      setState({ kind: "done", text: data.summary ?? "Done." });
      router.refresh();
    } catch {
      setState({ kind: "failed", text: "The server did not answer. The check may still be running, so look again in a minute." });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={run} disabled={state.kind === "busy"} className="a-button">
        {state.kind === "busy" ? "Checking every page" : "Check the pages now"}
      </button>
      <p role="status" className={state.kind === "failed" ? "text-[var(--a-problem)]" : "text-[var(--a-soft)]"}>
        {state.kind === "busy" ? "This takes up to a minute." : "text" in state ? state.text : ""}
      </p>
    </div>
  );
}
