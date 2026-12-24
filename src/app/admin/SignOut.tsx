"use client";

import { useState } from "react";

export default function SignOut() {
  const [state, setState] = useState<"ready" | "busy" | "failed">("ready");

  async function signOut() {
    setState("busy");
    try {
      const res = await fetch("/api/admin/logout", { method: "POST" });
      if (!res.ok) throw new Error();
      // A full load, so nothing of the panel is left in this tab's memory.
      window.location.replace("/admin/login");
    } catch {
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={state === "busy"}
      className="min-h-9 text-[0.8125rem] text-[var(--a-soft)] underline-offset-4 hover:underline disabled:opacity-60"
    >
      {state === "failed" ? "Not signed out. Try again" : "Sign out"}
    </button>
  );
}
