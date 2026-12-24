// The optional daily ceiling on data through the configured connection.
//
// Run: node --test test/proxy-budget.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";

const load = async (value) => {
  if (value === undefined) delete process.env.YTDLP_PROXY_DAILY_MB;
  else process.env.YTDLP_PROXY_DAILY_MB = value;
  return import(`../src/lib/proxy-budget.ts?${Math.random()}`);
};
const MB = 1024 * 1024;

test("with no ceiling nothing is refused, and nothing is counted to find out", async () => {
  for (const value of [undefined, "", "0", "-5", "lots"]) {
    const { proxyBudgetOk, PROXY_DAILY_MB } = await load(value);
    assert.equal(PROXY_DAILY_MB, 0, String(value));
    assert.equal(await proxyBudgetOk(() => assert.fail("read the log for nothing")), true);
  }
});

test("a ceiling refuses once the day's data has reached it", async () => {
  const { proxyBudgetOk } = await load("100");
  assert.equal(await proxyBudgetOk(async () => 99 * MB), true);
  assert.equal(await proxyBudgetOk(async () => 100 * MB), false);
});

test("the day starts at midnight UTC", async () => {
  const { proxyBudgetOk } = await load("100");
  let since;
  await proxyBudgetOk(async (s) => ((since = s), 0), Date.parse("2026-12-24T15:41:00Z"));
  assert.equal(new Date(since).toISOString(), "2026-12-24T00:00:00.000Z");
});
