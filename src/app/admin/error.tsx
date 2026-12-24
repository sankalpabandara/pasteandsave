"use client";

import { useEffect } from "react";
import "./admin.css";

/** Shown in place of a page that could not be made, instead of the site's own error page. */
export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="admin">
      <main className="mx-auto w-full max-w-xl px-4 py-16 sm:px-6">
        <h1 className="text-xl font-semibold">This page could not be loaded</h1>
        <p className="mt-2 text-[var(--a-soft)]">
          The site itself may be fine. If it was just updated, wait a few seconds and try again.
        </p>
        {error.digest && <p className="mt-2 text-[var(--a-muted)]">Number to look for in the server log: {error.digest}</p>}
        <div className="mt-5 flex gap-3">
          <button type="button" onClick={() => retry()} className="a-button a-button-main">
            Try again
          </button>
          {/* A full load on purpose: it also clears anything stale in this tab. */}
          <button type="button" onClick={() => window.location.assign("/admin")} className="a-button">
            Open the overview
          </button>
        </div>
      </main>
    </div>
  );
}
