// How the panel writes its numbers.

export const num = (n: number) => n.toLocaleString("en-US");

export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "68%", or a word when there is nothing to take a share of. */
export function pct(part: number, whole: number, none = "none yet"): string {
  if (whole <= 0) return none;
  const share = Math.round((part / whole) * 100);
  // 7 of 3,450 is not none, and 3,449 of 3,450 is not all of them.
  if (share === 0 && part > 0) return "under 1%";
  if (share === 100 && part < whole) return "over 99%";
  return `${share}%`;
}

/** "34 MB", "1.2 GB" */
export function size(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb >= 1000) return `${(mb / 1024).toFixed(mb >= 10_240 ? 0 : 1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  return bytes > 0 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : "0 MB";
}

/** "9 s", "2 min 5 s" */
export function duration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  return min < 10 && s % 60 ? `${min} min ${s % 60} s` : `${min} min`;
}

export const ROUTE_NAMES: Record<string, string> = {
  direct: "Direct",
  warp: "WARP",
  tor: "Tor",
  proxy: "Other proxy",
};
