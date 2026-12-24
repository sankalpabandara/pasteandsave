"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Status = "draft" | "approved" | "rejected";

export default function QueueButtons({ id, status }: { id: string; status: Status }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(next: Status) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/answer-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "That did not save.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status !== "approved" && (
        <button type="button" disabled={busy} onClick={() => decide("approved")} className="a-button a-button-main">
          Approve
        </button>
      )}
      {status !== "rejected" && (
        <button type="button" disabled={busy} onClick={() => decide("rejected")} className="a-button">
          Reject
        </button>
      )}
      {status !== "draft" && (
        <button type="button" disabled={busy} onClick={() => decide("draft")} className="a-button">
          Back to draft
        </button>
      )}
      <span role="status" className="text-[var(--a-problem)]">{error}</span>
    </div>
  );
}
