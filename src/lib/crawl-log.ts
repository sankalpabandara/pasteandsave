import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { CrawlEntry } from "./ai-reach";

// A small log of which assistants and search engines read which pages. Only the
// bot's name, what kind of bot it says it is, the page path and whether
// Markdown was asked for are written. No address, no user agent text and no
// query string, so it holds nothing about a person.

const DATA_DIR = path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "crawls.jsonl");
const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 10_000;
let writes = 0;
let ready = false;

export async function logCrawl(entry: Omit<CrawlEntry, "t">): Promise<void> {
  try {
    if (!ready) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      ready = true;
    }
    await fsp.appendFile(FILE, JSON.stringify({ t: Date.now(), ...entry }) + "\n", "utf8");
    // Look at the size now and then, not on every line.
    if (++writes % 200 === 0) {
      const { size } = await fsp.stat(FILE);
      if (size > MAX_BYTES) {
        const lines = (await fsp.readFile(FILE, "utf8")).split("\n").filter(Boolean);
        await fsp.writeFile(FILE, lines.slice(-KEEP).join("\n") + "\n", "utf8");
      }
    }
  } catch {
    // Never let a log line break a page.
  }
}

export async function readCrawls(): Promise<CrawlEntry[]> {
  let raw: string;
  try {
    raw = await fsp.readFile(FILE, "utf8");
  } catch {
    return [];
  }
  const out: CrawlEntry[] = [];
  for (const line of raw.split("\n")) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as CrawlEntry);
    } catch {
      // a torn line is skipped
    }
  }
  return out;
}
