"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { TZ_COOKIE } from "@/lib/day-range";

// Keeps the page current and says honestly how old it is.
//
// The old panel never moved on its own, and its Refresh button gave no sign
// of having done anything. This one refreshes every half minute while the tab
// is being looked at, and at once when somebody comes back to it.

const EVERY_MS = 30_000;

function ageLabel(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s} seconds ago`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} minute${min === 1 ? "" : "s"} ago` : "over an hour ago";
}

function cookieZone(): string | null {
  const m = new RegExp(`(?:^|; )${TZ_COOKIE}=([^;]*)`).exec(document.cookie);
  return m ? decodeURIComponent(m[1]!) : null;
}

export default function LiveBar({
  generatedAt,
  clock,
}: {
  /** When the server made this page. A new value means new figures. */
  generatedAt: number;
  /** The same moment, already written in the reader's time zone. */
  clock: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [age, setAge] = useState(0);
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // Asked first, because a refresh the server does not answer makes the
      // browser load the page from scratch, onto an error. The site is away
      // for a few seconds on every deploy.
      const res = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(8_000) });
      if (!res.ok) throw new Error("not ready");
      setOffline(false);
      startTransition(() => router.refresh());
    } catch {
      setOffline(true);
    } finally {
      busy.current = false;
    }
  }, [router]);

  // Days and times are made on the server, so it has to be told the zone. The
  // cookie is compared, not the page, because the two can spell one zone
  // differently (Asia/Calcutta, Asia/Kolkata) and would never agree.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone || cookieZone() === zone) return;
    document.cookie = `${TZ_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
    if (cookieZone() === zone) startTransition(() => router.refresh());
  }, [router]);

  useEffect(() => {
    // Counted from when it arrived here, not from the server's clock, so a
    // computer whose clock is off still shows the right age.
    const arrived = Date.now();
    let lastTry = arrived;
    const tick = () => {
      const now = Date.now();
      setAge(now - arrived);
      if (document.visibilityState === "visible" && now - lastTry >= EVERY_MS) {
        lastTry = now;
        void refresh();
      }
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [generatedAt, refresh]);

  return (
    <div className="flex items-center gap-3">
      <p className="text-[0.8125rem] text-[var(--a-muted)]" aria-live="off">
        {offline ? (
          <span className="text-[var(--a-problem)]">The server is not answering. These figures are from {clock}.</span>
        ) : (
          <>
            Updated {clock}
            <span className="tabular-nums">, {ageLabel(age)}</span>
          </>
        )}
      </p>
      <button type="button" onClick={() => void refresh()} disabled={pending} className="a-button min-w-[6.5rem]">
        {pending ? "Refreshing" : "Refresh"}
      </button>
    </div>
  );
}
