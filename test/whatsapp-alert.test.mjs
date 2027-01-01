// The alert for a lost WhatsApp number: the real ops/health-watchdog.sh with
// ops/lib-whatsapp.sh and ops/lib-alert.sh, and stand ins for curl, pm2 and ss.
// No message leaves this computer.
//
// On 2027-01-01 WhatsApp logged our number out and nobody was told. The
// stickers and the Status videos stayed away for three hours.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const ops = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "ops");
const bash = spawnSync("bash", ["-c", "command -v stat && uname"], { encoding: "utf8" });
const skip = bash.status === 0 ? false : "bash is not installed here";
const MINUTE = 60_000;
const NUMBER = "10000000001";

/** A healthy site whose bot says what the test wants. */
function server() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "whatsapp-alert-"));
  const at = (...p) => path.join(dir, ...p);
  const text = (p, s, mode) => {
    fs.mkdirSync(path.dirname(at(p)), { recursive: true });
    fs.writeFileSync(at(p), s.replace(/\r\n/g, "\n"));
    if (mode) fs.chmodSync(at(p), mode);
  };
  for (const f of ["health-watchdog.sh", "lib-alert.sh", "lib-app.sh", "lib-exposure.sh", "lib-whatsapp.sh"]) {
    text(`ops/${f}`, fs.readFileSync(path.join(ops, f), "utf8"));
  }
  text("ecosystem.config.js", "module.exports = { apps: [{ env: { PORT: 4100 } }] };");
  text("sent", "");
  const bin = (name, body) => text(`fake/${name}`, `#!/usr/bin/env bash\n${body}\n`, 0o755);
  bin("curl", `case "$*" in *ntfy*) echo "$*" >> "$W/sent" ;; esac; printf 200`);
  for (const name of ["pm2", "ss", "iptables", "sendmail", "msmtp", "mail"]) bin(name, "exit 0");
  const env = {
    APP_DIR: "$W",
    STATE_DIR: "$W/state",
    ALERT_STATE_DIR: "$W/alerts",
    ALERT_EMAIL: "",
    ALERT_WEBHOOK_URL: "https://ntfy.example/topic",
    WHATSAPP_STATUS: "$W/bot-status.json",
    WHATSAPP_AWAY: "$W/whatsapp-away",
  };
  const older = (p, minutes) => {
    const then = new Date(Date.now() - minutes * MINUTE);
    fs.utimesSync(at(p), then, then);
  };
  return {
    text,
    older,
    /** What ops/wabot/index.mjs writes once a minute. */
    bot(status, minutesAgo = 0) {
      const all = { ready: false, invite: null, number: NUMBER, reason: null, updatedAt: Date.now() - minutesAgo * MINUTE, ...status };
      text("bot-status.json", JSON.stringify(all, null, 2));
    },
    /** One round of the watchdog. Gives the messages it sent. */
    async look() {
      const before = fs.readFileSync(at("sent"), "utf8").length;
      const lines = Object.entries(env).map(([k, v]) => `export ${k}="${v}"`);
      const all = ['W="$(pwd)"', "export W", 'PATH="$W/fake:$PATH"', ...lines, "bash ops/health-watchdog.sh"].join("\n");
      const out = await new Promise((resolve, reject) => {
        const child = spawn("bash", ["-c", all], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
        let said = "";
        child.stdout.on("data", (c) => (said += c));
        child.stderr.on("data", (c) => (said += c));
        child.on("error", reject);
        child.on("close", (code) => (code === 0 ? resolve(said) : reject(new Error(`exit ${code}: ${said}`))));
      });
      assert.doesNotMatch(out, /unbound|not found|syntax|unhealthy/i);
      return fs.readFileSync(at("sent"), "utf8").slice(before).split("\n").filter(Boolean);
    },
    away: () => fs.existsSync(at("whatsapp-away")),
  };
}

const REMOVED = { ready: false, reason: "disconnected 401" };
const READY = { ready: true, invite: "https://chat.whatsapp.com/x", reason: null };

describe("the alert for a lost WhatsApp number", { concurrency: 4 }, () => {
  test("nothing is sent while it works, or where there is no bot", { skip }, async () => {
    const s = server();
    assert.deepEqual(await s.look(), []);
    s.bot(READY);
    assert.deepEqual(await s.look(), []);
    assert.equal(s.away(), false);
  });

  test("a removed number is told at once, and once", { skip }, async () => {
    const s = server();
    s.bot(REMOVED);
    const [message, ...more] = await s.look();
    assert.deepEqual(more, []);
    assert.match(message, /Title: PasteAndSave: WhatsApp removed our number/);
    assert.match(message, /linked again with the spare phone/);
    assert.ok(!message.includes(NUMBER), "the number stays private");
    assert.deepEqual(await s.look(), []);
    // Half an hour is when other alerts come again.
    s.older("alerts/WhatsAppremovedournumber", 45);
    assert.deepEqual(await s.look(), []);
    s.older("alerts/WhatsAppremovedournumber", 24 * 60 + 1);
    assert.equal((await s.look()).length, 1, "and again a day later");
  });

  test("linked again and removed again is told again", { skip }, async () => {
    const s = server();
    s.bot(REMOVED);
    assert.equal((await s.look()).length, 1);
    s.bot(READY);
    assert.deepEqual(await s.look(), []);
    s.bot(REMOVED);
    assert.equal((await s.look()).length, 1);
  });

  test("a short gap is not told, a long one is", { skip }, async () => {
    const s = server();
    s.bot({ reason: "disconnected 408" });
    assert.deepEqual(await s.look(), []);
    s.older("whatsapp-away", 10);
    assert.deepEqual(await s.look(), []);
    s.older("whatsapp-away", 16);
    const [message] = await s.look();
    assert.match(message, /our WhatsApp is not working/);
    assert.match(message, /disconnected 408/);
    assert.deepEqual(await s.look(), []);
    s.bot(READY);
    await s.look();
    assert.equal(s.away(), false, "the next gap counts from its own start");
  });

  test("a removed number is told even after a gap was", { skip }, async () => {
    const s = server();
    s.bot({ reason: "disconnected 408" });
    await s.look();
    s.older("whatsapp-away", 20);
    assert.equal((await s.look()).length, 1);
    s.bot(REMOVED);
    assert.match((await s.look())[0], /WhatsApp removed our number/);
  });

  test("a bot that stopped, and a file that cannot be read, count as away", { skip }, async () => {
    const s = server();
    s.bot(READY, 6);
    await s.look();
    s.older("whatsapp-away", 16);
    assert.match((await s.look())[0], /the bot is not running/);

    const broken = server();
    broken.text("bot-status.json", "{");
    await broken.look();
    broken.older("whatsapp-away", 16);
    assert.match((await broken.look())[0], /its status cannot be read/);
  });

  test("what the bot gives as its reason cannot add anything to the message", { skip }, async () => {
    const s = server();
    s.bot({ reason: '"; touch x; $(touch y) `touch z`\nTitle: other' });
    await s.look();
    s.older("whatsapp-away", 16);
    const [message] = await s.look();
    assert.match(message, / touch x touch y touch z/);
    assert.doesNotMatch(message, /[$`";]/);
  });
});
