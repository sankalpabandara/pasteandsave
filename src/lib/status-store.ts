import fsp from "node:fs/promises";
import path from "node:path";
import { readEvents } from "./analytics";
import {
  buildHealth,
  diffStates,
  type HealthReport,
  type HealthState,
  type StatusChange,
} from "./platform-health";

// The server half of the status page: reads the event log, keeps the report
// for a few minutes so a crowd of readers costs one pass over the file, and
// writes down each time a site's state changes.

const DATA_DIR = path.join(process.cwd(), "data");
const LOG_FILE = path.join(DATA_DIR, "status-log.json");
const KEEP_CHANGES = 100;
const CACHE_MS = 5 * 60 * 1000;

type StatusLog = {
  /** The last state seen for each site, so the next report can be compared to it. */
  states: Record<string, HealthState>;
  changes: StatusChange[];
};

let cached: { at: number; report: HealthReport } | null = null;
let pending: Promise<HealthReport> | null = null;

export async function getHealth(): Promise<HealthReport> {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_MS) return cached.report;
  // One pass at a time: a burst of readers shares the same read.
  pending ??= (async () => {
    try {
      const report = buildHealth(await readEvents(), Date.now());
      cached = { at: Date.now(), report };
      return report;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

export async function readStatusLog(): Promise<StatusLog> {
  try {
    const parsed = JSON.parse(await fsp.readFile(LOG_FILE, "utf8")) as Partial<StatusLog>;
    return { states: parsed.states ?? {}, changes: Array.isArray(parsed.changes) ? parsed.changes : [] };
  } catch {
    return { states: {}, changes: [] };
  }
}

/**
 * Compares the current report with the states last written down and records
 * what changed. The first run only writes the starting states, so it does not
 * announce a change for every site.
 */
export async function recordStatusChanges(report?: HealthReport): Promise<StatusChange[]> {
  const current = report ?? (await getHealth());
  const log = await readStatusLog();
  const first = Object.keys(log.states).length === 0;
  const changes = first ? [] : diffStates(log.states, current);
  const states: Record<string, HealthState> = {};
  for (const p of current.platforms) states[p.slug] = p.state;
  try {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(
      LOG_FILE,
      JSON.stringify({ states, changes: [...changes, ...log.changes].slice(0, KEEP_CHANGES) } satisfies StatusLog),
      "utf8",
    );
  } catch {
    // Best effort: the page still works without the log.
  }
  return changes;
}
