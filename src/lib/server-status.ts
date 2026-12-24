import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { spawn } from "node:child_process";
import { MAX_CONCURRENT_JOBS, jobLimiter, lookupLimiter } from "./concurrency";
import { regionExitBase, regionExitEnabled } from "./region-exit";
import { YTDLP_PATH } from "./ytdlp";

// How the machine and the tools are doing right now, for the admin panel.
// Nothing here waits long: a figure that is not ready yet is left out.

export type ServerStatus = {
  /** Downloads running and links waiting to be checked, this moment. */
  jobs: { active: number; max: number };
  lookupsWaiting: number;
  disk: { free: number; total: number } | null;
  memory: { free: number; total: number };
  /** The load over the last five minutes for each core. Null on Windows. */
  loadPerCore: number | null;
  startedAt: number;
  builtAt: number | null;
  commit: string;
  /** yt-dlp's own version, which is the date it was released. */
  ytdlp: string | null;
  /** Whether the Tor client answers. Null when it is switched off. */
  tor: boolean | null;
};

function disk(): ServerStatus["disk"] {
  try {
    const s = fs.statfsSync(process.cwd());
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

// Asking yt-dlp its version unpacks 82 MB and takes over a second, so it is
// asked a few times a day, in the background, and the last answer shown.
const ASK_EVERY_MS = 6 * 60 * 60 * 1000;
let version: string | null = null;
let askedAt = 0;

function ytdlpVersion(): string | null {
  if (Date.now() - askedAt < (version ? ASK_EVERY_MS : 60_000)) return version;
  askedAt = Date.now();
  try {
    let out = "";
    const child = spawn(YTDLP_PATH, ["--version"], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const timer = setTimeout(() => child.kill("SIGTERM"), 20_000);
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.on("error", () => clearTimeout(timer));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) version = out.trim().split(/\s+/)[0]?.slice(0, 40) || version;
    });
  } catch {
    // Left as it was.
  }
  return version;
}

function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function tor(): Promise<boolean | null> {
  if (!regionExitEnabled()) return null;
  try {
    const u = new URL(regionExitBase());
    return await answers(u.hostname, Number(u.port) || 9050);
  } catch {
    return false;
  }
}

export async function serverStatus(): Promise<ServerStatus> {
  const cores = Math.max(1, os.cpus().length);
  const built = Number(process.env.SITE_BUILT_AT);
  return {
    jobs: { active: jobLimiter.activeCount, max: MAX_CONCURRENT_JOBS },
    lookupsWaiting: lookupLimiter.queueLength,
    disk: disk(),
    memory: { free: os.freemem(), total: os.totalmem() },
    loadPerCore: process.platform === "win32" ? null : os.loadavg()[1]! / cores,
    startedAt: Date.now() - Math.round(process.uptime() * 1000),
    builtAt: Number.isFinite(built) && built > 0 ? built : null,
    commit: process.env.SITE_COMMIT || "",
    ytdlp: ytdlpVersion(),
    tor: await tor(),
  };
}
