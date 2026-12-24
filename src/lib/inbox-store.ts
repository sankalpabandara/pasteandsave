import fsp from "node:fs/promises";
import path from "node:path";
import { FACTS } from "@/content/facts";
import { readEvents } from "./analytics";
import { buildReach, type ReachReport } from "./ai-reach";
import { readCrawls } from "./crawl-log";
import { buildInbox, decide, mergeQueue, type InboxReport, type QueueItem, type QueueStatus, type SearchQuery } from "./question-inbox";
import { getSearchConsoleSummary } from "./search-console";
import { getHealth, recordStatusChanges } from "./status-store";
import { CODE_MEANING, PLATFORMS, STATE_LABEL, failureKind, platformOfHost } from "./platform-health";

// The daily job behind the AI reach page: it reads what the site already
// records, writes the day's snapshot, and fills the question inbox. It never
// publishes anything. A person approves or rejects each draft.

const DATA_DIR = path.join(process.cwd(), "data");
const QUEUE_FILE = path.join(DATA_DIR, "answer-queue.json");
const REACH_FILE = path.join(DATA_DIR, "ai-reach.json");

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fsp.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  // Write beside the file and rename, so a reader never sees half a file.
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(value), "utf8");
  await fsp.rename(tmp, file);
}

export async function readQueue(): Promise<QueueItem[]> {
  const q = await readJson<QueueItem[]>(QUEUE_FILE);
  return Array.isArray(q) ? q : [];
}

export async function readReach(): Promise<ReachReport | null> {
  return readJson<ReachReport>(REACH_FILE);
}

/** Works out the day's snapshot and inbox. Every step is allowed to fail on its own. */
export async function runDailyReach(now = Date.now()): Promise<{ candidates: number; queue: number; changes: number }> {
  const health = await getHealth();
  const changes = await recordStatusChanges(health).catch(() => []);

  const [events, crawls] = await Promise.all([readEvents(), readCrawls()]);
  const reach = buildReach(events, crawls, now);
  await writeJson(REACH_FILE, reach);

  let queries: SearchQuery[] = [];
  try {
    const gsc = await getSearchConsoleSummary();
    if (gsc.status === "ok") queries = gsc.data.topQueries.map((q) => ({ query: q.query, impressions: q.impressions, clicks: q.clicks, position: q.position }));
  } catch {
    // Search Console is optional.
  }

  const report: InboxReport = buildInbox({
    now,
    health,
    helpers: { PLATFORMS, STATE_LABEL, CODE_MEANING, failureKind, platformOfHost },
    events,
    reach,
    queries,
    facts: FACTS.map((f) => ({ id: f.id, statement: f.statement, source: f.source })),
  });
  const queue = mergeQueue(await readQueue(), report);
  await writeJson(QUEUE_FILE, queue);
  return { candidates: report.candidates.length, queue: queue.length, changes: changes.length };
}

/** Records the owner's decision. Returns false when the item is not in the queue. */
export async function decideItem(id: string, status: QueueStatus): Promise<boolean> {
  const next = decide(await readQueue(), id, status, Date.now());
  if (!next) return false;
  await writeJson(QUEUE_FILE, next);
  return true;
}
