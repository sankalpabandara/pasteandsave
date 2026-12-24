// The scripts that keep the WARP exits connected: ops/lib-warp.sh and
// ops/warp-pool.sh, run for real against stand ins for docker, warp-cli, curl
// and yt-dlp. Time is a stand in too: sleep moves a clock that date reads, so
// waits of minutes take no time and can be measured exactly.
//
// On 2026-12-24 the scripts deleted a registration before they knew they could
// have another, and Cloudflare turned down 407 requests that came too fast.
// The exits sat with no registration, and the panel said YouTube refused them.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const ops = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "ops");
const bash = spawnSync("bash", ["-c", "command -v sha256sum && uname"], { encoding: "utf8" });
const skip = bash.status === 0 ? false : "bash is not installed here";
const START = 1_800_000_000;

/** A server with its own clock, its own files and a Cloudflare that can say no. */
function server({ refuseNew = 0, youtube = "refuse" } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "warp-exits-"));
  const at = (...p) => path.join(dir, ...p);
  const text = (p, s, mode) => {
    fs.mkdirSync(path.dirname(at(p)), { recursive: true });
    fs.writeFileSync(at(p), s.replace(/\r\n/g, "\n"));
    if (mode) fs.chmodSync(at(p), mode);
  };
  for (const f of ["lib-warp.sh", "lib-alert.sh", "warp-pool.sh", "warp-pool/Dockerfile", "warp-pool/entrypoint.sh"]) {
    text(`ops/${f}`, fs.readFileSync(path.join(ops, f), "utf8"));
  }
  text("clock", String(START));
  text("calls", "");
  text("refuse", String(refuseNew));
  const bin = (name, body) => text(`fake/${name}`, `#!/usr/bin/env bash\n${body}\n`, 0o755);
  bin("date", `if [ "$1" = +%s ]; then cat "$W/clock"; else echo 2026-12-25 00:00:00; fi`);
  bin("sleep", `echo $(( $(cat "$W/clock") + $1 )) > "$W/clock.new"; mv -f "$W/clock.new" "$W/clock"`);
  bin("flock", `exit 0`);
  // warp <exit name> <words after --accept-tos>
  bin(
    "warp",
    `name="$1"; shift
     echo "$(cat "$W/clock") $name $*" >> "$W/calls"
     case "$*" in
       "registration delete") rm -f "$W/reg-$name" ;;
       "registration new")
         left="$(cat "$W/refuse")"
         if [ "$left" -gt 0 ]; then echo $((left - 1)) > "$W/refuse"; echo "Error" >&2; exit 1; fi
         n=$(( $(cat "$W/count" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$W/count"
         echo "2a09:bac1:1::$n" > "$W/reg-$name" ;;
       status) if [ -f "$W/reg-$name" ]; then echo "Status update: Connected"; else echo "Status update: Unable"; echo "Reason: Registration Missing due to: Does not exist in API"; fi ;;
     esac`,
  );
  bin(
    "docker",
    `case "$1" in
       image) cat "$APP_DIR/ops/warp-pool/Dockerfile" "$APP_DIR/ops/warp-pool/entrypoint.sh" | sha256sum | cut -c1-12 ;;
       inspect) echo true ;;
       restart) echo "$(cat "$W/clock") $2 restart" >> "$W/calls" ;;
       exec) name="$2"; shift 2; [ "$1" = warp-cli ] && { shift 2; exec warp "$name" "$@"; }; exit 0 ;;
     esac`,
  );
  // The proxy's port says which exit is asked: 40001 is ps-warp-1.
  const exitOf = `for a in "$@"; do case "$a" in socks5h://*) port="\${a##*:}" ;; esac; done; reg="$W/reg-ps-warp-$((port - 40000))"`;
  bin("curl", `${exitOf}; case "$*" in *speed.cloudflare*) echo 9000000 ;; *) cat "$reg" 2>/dev/null ;; esac`);
  text(
    "bin/yt-dlp",
    `#!/usr/bin/env bash\n${exitOf}\necho "$(cat "$W/clock") $(basename "$reg" | cut -c5-) youtube" >> "$W/calls"\n` +
      (youtube === "accept" ? "exit 0\n" : `echo "ERROR: Sign in to confirm you're not a bot"; exit 1\n`),
    0o755,
  );
  const env = {
    APP_DIR: "$W",
    WARP_REG_LOCK: "$W/reg.lock",
    WARP_REG_STATE: "$W/reg-next",
    WARP_POOL_STATE: "$W/state",
    WARP_POOL_FILE: "$W/data/warp-pool.json",
    WARP_POOL_SUSPECT_DIR: "$W/suspect",
    WARP_POOL_LOCK: "$W/pool.lock",
    ALERT_STATE_DIR: "$W/alerts",
    ALERT_EMAIL: "",
    ALERT_WEBHOOK_URL: "",
  };
  const lines = Object.entries(env).map(([k, v]) => `export ${k}="${v}"`);
  return {
    text,
    run(script, size = 0) {
      const all = ['W="$(pwd)"', "export W", 'PATH="$W/fake:$PATH"', ...lines, `export WARP_POOL_SIZE=${size}`, script].join("\n");
      return new Promise((resolve, reject) => {
        const child = spawn("bash", ["-c", all], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        child.stdout.on("data", (c) => (out += c));
        child.stderr.on("data", (c) => (out += c));
        child.on("error", reject);
        child.on("close", () => resolve(out));
      });
    },
    calls: () =>
      fs.readFileSync(at("calls"), "utf8").split("\n").filter(Boolean).map((l) => {
        const [t, name, ...what] = l.split(" ");
        return { t: Number(t) - START, name, what: what.join(" ") };
      }),
    registered: (name) => fs.existsSync(at(`reg-${name}`)),
    pool: () => Object.fromEntries(JSON.parse(fs.readFileSync(at("data/warp-pool.json"), "utf8")).members.map((m) => [m.name, m])),
  };
}

const register = (kind) => `. ops/lib-warp.sh; warp_register ${kind} warp one; echo "answer $?"`;

// Side by side: each has its own folder, and starting programs is most of the time.
describe("WARP exits", { concurrency: 4 }, () => {
  test("an exit keeps its registration until its turn for a new one comes", { skip }, async () => {
    const s = server();
    s.text("reg-one", "2a09:old");
    s.text("reg-next", String(START + 40));
    assert.match(await s.run(register("replace")), /answer 0/);
    assert.deepEqual(s.calls().map((c) => [c.t, c.what]), [[40, "registration delete"], [40, "registration new"]]);
    assert.ok(s.registered("one"));
  });

  test("two requests never come closer together than the gap", { skip }, async () => {
    const s = server();
    await s.run(`. ops/lib-warp.sh; warp_register replace warp one; warp_register replace warp two; warp_register replace warp one`);
    assert.deepEqual(s.calls().filter((c) => c.what === "registration new").map((c) => c.t), [0, 15, 30]);
  });

  test("a request that is turned down is made again after the pause, not at once", { skip }, async () => {
    const s = server({ refuseNew: 1 });
    s.text("reg-one", "2a09:old");
    assert.match(await s.run(register("replace")), /answer 0/);
    assert.deepEqual(s.calls().map((c) => [c.t, c.what]), [[0, "registration delete"], [0, "registration new"], [90, "registration new"]]);
    assert.ok(s.registered("one"));
  });

  test("it stops asking after three refusals, and leaves the pause for the next caller", { skip }, async () => {
    const s = server({ refuseNew: 99 });
    assert.match(await s.run(register("missing")), /answer 1/);
    assert.deepEqual(s.calls().map((c) => c.t), [0, 90, 180]);
    assert.match(await s.run(". ops/lib-warp.sh; echo wait $(warp_reg_wait)"), /wait 90/);
  });

  test("a damaged note or a clock set back does not stop registrations", { skip }, async () => {
    for (const note of ["", "nonsense", String(START + 9_000_000)]) {
      const s = server();
      s.text("reg-next", note);
      assert.match(await s.run(register("missing")), /answer 0/, note);
      assert.ok(s.calls()[0].t <= 90, note);
    }
  });

  test("an exit with no registration is connected again without waiting out its rest", { skip }, async () => {
    const s = server();
    s.text("state/ps-warp-1", `down ${START - 60} 2a09:gone refused\n`);
    s.text("state/ps-warp-2", `healthy ${START - 60} 2a09:good\n`);
    s.text("reg-ps-warp-2", "2a09:good");
    const out = await s.run("bash ops/warp-pool.sh", 2);
    assert.match(out, /ps-warp-1 had no registration, it has one again/);
    assert.ok(s.registered("ps-warp-1"));
    const { "ps-warp-1": one, "ps-warp-2": two } = s.pool();
    assert.equal(one.exit, "2a09:bac1:1::1");
    assert.equal(one.why, "untested");
    assert.equal(one.healthy, false);
    assert.equal(one.checkedAt, START - 60);
    assert.equal(two.healthy, true);
    // Its rest is not over and the other exit is fresh, so YouTube is not asked.
    assert.equal(s.calls().filter((c) => c.what === "youtube").length, 0);
    assert.equal(s.calls().filter((c) => c.what === "restart").length, 0);
  });

  test("the list says refused only for an exit that is connected", { skip }, async () => {
    const s = server();
    s.text("state/ps-warp-1", `down 0 unknown\n`);
    s.text("reg-ps-warp-1", "2a09:first");
    await s.run("WARP_POOL_MAX_SWAPS=2 bash ops/warp-pool.sh", 1);
    const one = s.pool()["ps-warp-1"];
    assert.equal(one.why, "refused");
    assert.equal(one.exit, "2a09:bac1:1::2");
    assert.ok(s.registered("ps-warp-1"));
  });

  test("an exit left with nothing by Cloudflare is shown as not connected, and not tested", { skip }, async () => {
    const s = server({ refuseNew: 99 });
    s.text("state/ps-warp-1", `down 0 unknown\n`);
    s.text("reg-ps-warp-1", "2a09:first");
    await s.run("bash ops/warp-pool.sh", 1);
    const one = s.pool()["ps-warp-1"];
    assert.equal(one.why, "offline");
    assert.equal(one.exit, "unknown");
    assert.equal(s.calls().filter((c) => c.what === "youtube").length, 1);
    // The next run connects it as soon as Cloudflare agrees.
    s.text("refuse", "0");
    await s.run("bash ops/warp-pool.sh", 1);
    assert.ok(s.registered("ps-warp-1"));
  });

  test("an exit YouTube answers is left alone", { skip }, async () => {
    const s = server({ youtube: "accept" });
    s.text("state/ps-warp-1", `down 0 unknown\n`);
    s.text("reg-ps-warp-1", "2a09:first");
    await s.run("bash ops/warp-pool.sh", 1);
    assert.equal(s.pool()["ps-warp-1"].healthy, true);
    assert.equal(s.pool()["ps-warp-1"].why, "");
    assert.equal(s.calls().filter((c) => c.what.startsWith("registration")).length, 0);
  });
});
