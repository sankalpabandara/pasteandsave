// All checks run offline. Only the first creates a real (idle) Baileys socket.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import * as baileys from "baileys";
import pino from "pino";

test("the installed socket handles server pings and quickly resumes an established connection", async (t) => {
  const sock = baileys.default({
    autoConnect: false,
    auth: { creds: baileys.initAuthCreds(), keys: { get: async () => ({}), set: async () => {} } },
    logger: pino({ level: "silent" }),
  });
  t.after(() => sock.destroy());
  assert.equal(sock.status, "idle");
  assert.ok(sock.ws.listenerCount("CB:iq,xmlns:urn:xmpp:ping"), "missing WhatsApp server ping handler");
  const dropped = { isLoggedIn: true, attempt: 1, initiatedBy: "transport", openForMs: 120_000 };
  const delay = baileys.defaultReconnectPolicy({ ...dropped, statusCode: 408 });
  assert.ok(typeof delay === "number" && delay >= 0 && delay <= 250);
  for (const statusCode of [401, 403, 411, 440]) {
    assert.equal(baileys.defaultReconnectPolicy({ ...dropped, initiatedBy: "server", statusCode }), false);
  }
});

async function startBot(t, creds) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wabot-session-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const auth = path.join(dir, "auth");
  const state = path.join(dir, "state.json");
  const marker = path.join(auth, "marker");
  await fs.mkdir(auth);
  await fs.writeFile(marker, "keep");
  await fs.writeFile(state, JSON.stringify({ groups: ["test@g.us"], current: "test@g.us" }));
  Object.assign(process.env, { STICKER_STORE_DIR: dir, WABOT_AUTH_DIR: auth, WABOT_STATE_FILE: state, BOT_NUMBER: "10000000000" });
  const status = async () => JSON.parse(await fs.readFile(path.join(dir, "bot-status.json"), "utf8"));
  const waitFor = async (match) => {
    for (let i = 0; i < 100; i++) {
      if (match(await status())) return;
      await sleep(10);
    }
    assert.fail("status did not change: " + JSON.stringify(await status()));
  };
  let options;
  const counts = { starts: 0, sockets: 0, creates: 0, pairing: 0 };
  const socket = {
    ev: new EventEmitter(), ws: new EventEmitter(), authState: { creds }, user: creds.me,
    connect: async () => { counts.starts++; },
    requestPairingCode: async () => { counts.pairing++; return "TESTCODE"; },
    groupMetadata: async () => ({ participants: [] }),
    groupInviteCode: async () => "abcdefghijk",
    groupCreate: async () => { counts.creates++; throw new Error("unexpected group creation"); },
  };
  const makeSocket = (config) => { options = config; counts.sockets++; return socket; };
  const namedExports = {
    ...baileys,
    useMultiFileAuthState: async () => ({ state: socket.authState, saveCreds: async () => {} }),
  };
  delete namedExports.default;
  // The server runs Node 22. Newer versions have a different mock API.
  const [major, minor] = process.versions.node.split(".").map(Number);
  t.mock.module("baileys", major > 24 || (major === 24 && minor >= 19)
    ? { exports: { ...namedExports, default: makeSocket } }
    : { namedExports, defaultExport: makeSocket });
  assert.equal((await import("baileys")).default, makeSocket);
  const timers = [];
  t.mock.method(globalThis, "setInterval", () => {});
  t.mock.method(globalThis, "setTimeout", (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; });
  await import(`./index.mjs?case=${encodeURIComponent(t.name)}`);
  const update = (args) => socket.ev.emit("connection.update", args);
  const close = (code) => update({ connection: "close", lastDisconnect: {
    initiatedBy: code === 408 ? "transport" : "server",
    error: { output: { statusCode: code }, data: code === 401 ? { tag: "conflict", attrs: { type: "device_removed" } } : {} },
  } });
  return { status, waitFor, socket, options, counts, marker, dir, update, close, timers };
}

test("the bot keeps one session across timeouts and ignores a late group response after removal", async (t) => {
  const { status, waitFor, socket, options, counts, marker, update, close, timers } =
    await startBot(t, { me: { id: "1@s.whatsapp.net" }, account: {}, registered: false });
  update({ connection: "open" });
  await waitFor((s) => s.ready);
  close(408);
  await waitFor((s) => s.reason === "disconnected 408");
  await sleep(30);
  assert.equal(await fs.readFile(marker, "utf8").catch(() => "deleted"), "keep");
  assert.equal(options.autoConnect, false);
  assert.equal(options.version, undefined);
  const drop = { initiatedBy: "transport", attempt: 1, isLoggedIn: true, statusCode: 408, openForMs: 60000 };
  assert.equal(typeof options.reconnect(drop), "number");
  assert.equal(options.reconnect({ ...drop, initiatedBy: "server", statusCode: 440 }), false);
  update({ connection: "open" });
  await waitFor((s) => s.ready);
  close(408);
  await waitFor((s) => !s.ready);
  let finish;
  socket.groupInviteCode = () => new Promise((resolve) => { finish = resolve; });
  update({ connection: "open" });
  await sleep(10);
  close(401);
  await waitFor((s) => s.reason === "disconnected 401");
  finish("expired-invite");
  await sleep(50);
  const final = await status();
  assert.equal(final.ready, false);
  assert.equal(final.reason, "disconnected 401");
  assert.equal(await fs.readFile(marker, "utf8"), "keep");
  assert.deepEqual(counts, { sockets: 1, starts: 1, creates: 0, pairing: 0 });
  assert.deepEqual(timers.map((x) => x.ms), [1800000, 1800000], "only two group rechecks");
});

test("a restart midway through phone pairing can issue a new code", async (t) => {
  const { waitFor, update, counts, options, dir } =
    await startBot(t, { me: { id: "1@s.whatsapp.net" }, registered: true, pairingCode: "old" });
  update({ connection: "connecting" });
  update({ qr: "fake" });
  update({ qr: "duplicate" });
  assert.equal(counts.pairing, 1);
  await waitFor((s) => s.reason === "not linked");
  const file = path.join(dir, "wabot-pairing.json");
  assert.equal(JSON.parse(await fs.readFile(file, "utf8")).code, "TEST-CODE");
  if (process.platform !== "win32") assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const ctx = { initiatedBy: "local", statusCode: 408, attempt: 1, isLoggedIn: false };
  assert.equal(options.reconnect(ctx), 2000);
  assert.equal(options.reconnect({ ...ctx, initiatedBy: "server", statusCode: 401 }), false);
  update({ isNewLogin: true });
  assert.equal(options.reconnect({ ...ctx, initiatedBy: "server", statusCode: 515 }), 0);
  update({ loginFailure: { kind: "locked" } });
  assert.equal(options.reconnect({ ...ctx, initiatedBy: "server", isLoggedIn: true, statusCode: 406 }), false);
});

test("a group lookup timeout retries the original group only", async (t) => {
  const { socket, update, counts, waitFor, timers } = await startBot(t, { me: { id: "1@s.whatsapp.net" } });
  const lookup = socket.groupMetadata;
  socket.groupMetadata = async () => { throw Object.assign(new Error("timeout"), { output: { statusCode: 408 } }); };
  update({ connection: "open" });
  await waitFor((s) => !s.ready && s.reason === "no group");
  assert.equal(counts.creates, 0);
  assert.equal(timers[0].ms, 30_000);
  socket.groupMetadata = lookup;
  timers[0].fn();
  await waitFor((s) => s.ready);
  assert.equal(counts.starts, 1);
});

test("an invite error never creates an extra group", async (t) => {
  const { socket, update, counts, waitFor } = await startBot(t, { me: { id: "1@s.whatsapp.net" } });
  socket.groupInviteCode = async () => { throw Object.assign(new Error("forbidden"), { output: { statusCode: 403 } }); };
  update({ connection: "open" });
  await waitFor((s) => s.reason === "no group");
  assert.equal(counts.creates, 0);
});
