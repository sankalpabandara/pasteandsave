// Keeps an answer for a few minutes, so the panel can refresh itself without
// asking Google the same thing every half minute, and never waits on Google
// for long.
//
// No relative imports, so the tests can load this file on its own.

export type Remembered<T> = { value: T; at: number };

type Entry = { at: number; good: boolean; value: unknown };

const kept = new Map<string, Entry>();
const running = new Map<string, Promise<Entry>>();

const GOOD_FOR_MS = 5 * 60 * 1000;
// A failure is asked again sooner, but not on every refresh.
const BAD_FOR_MS = 60 * 1000;

/**
 * The kept answer when it is recent, a new one otherwise. Two askers at once
 * share one request.
 */
export async function remember<T>(
  key: string,
  ask: () => Promise<T>,
  isGood: (value: T) => boolean,
  now = Date.now(),
): Promise<Remembered<T>> {
  const old = kept.get(key);
  if (old && now - old.at < (old.good ? GOOD_FOR_MS : BAD_FOR_MS)) {
    return { value: old.value as T, at: old.at };
  }
  let run = running.get(key);
  if (!run) {
    run = ask()
      .then((value) => {
        const entry = { at: now, good: isGood(value), value };
        kept.set(key, entry);
        return entry;
      })
      .finally(() => running.delete(key));
    running.set(key, run);
  }
  const entry = await run;
  return { value: entry.value as T, at: entry.at };
}

/** Tests only. */
export function forgetAll(): void {
  kept.clear();
  running.clear();
}
