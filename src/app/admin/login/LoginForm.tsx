"use client";

import { useState, type FormEvent } from "react";

export default function LoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Sign in failed. Try again.");
        setLoading(false);
        return;
      }
      // A full load, so nothing from before signing in is kept.
      window.location.replace("/admin");
    } catch {
      setError("The server did not answer. Try again.");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5">
      <label htmlFor="admin-password" className="font-medium">
        Password
      </label>
      <input
        id="admin-password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        aria-describedby={error ? "admin-login-error" : undefined}
        autoFocus
        className="a-field mt-1.5 min-h-11 text-base"
      />
      <p id="admin-login-error" role="alert" className="mt-2 text-[var(--a-problem)] empty:hidden">
        {error}
      </p>
      <button type="submit" disabled={loading || !password} className="a-button a-button-main mt-4 min-h-11 w-full">
        {loading ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
