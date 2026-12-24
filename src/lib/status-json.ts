import {
  FAILING_BELOW,
  MIN_CHECKS,
  MIN_DAY_CHECKS,
  STATE_LABEL,
  WORKING_AT,
  type HealthReport,
  type PlatformHealth,
  type StatusChange,
} from "./platform-health";
import { toolPageFor } from "./status-text";

// The one description of a site's status that the JSON endpoint and the MCP
// tool both return, so they cannot drift apart.

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function platformJson(p: PlatformHealth, base: string) {
  const tool = toolPageFor(p.slug);
  return {
    slug: p.slug,
    name: p.name,
    state: p.state,
    label: STATE_LABEL[p.state],
    successRate7d: p.week.rate,
    checks7d: p.week.counted,
    successRate24h: p.day.rate,
    checks24h: p.day.counted,
    linkProblems7d: p.week.linkFailures,
    mostCommonServiceFailure: p.topServiceCode,
    lastSuccessAt: iso(p.lastOkAt),
    downloaderPage: tool ? `${base}/${tool}` : null,
  };
}

export const STATUS_METHOD = {
  source: "Link checks that visitors ran on pasteandsave.com. Not synthetic tests.",
  window: `Last 7 days. A busy last 24 hours (${MIN_DAY_CHECKS} or more checks) can lower the status before the week does.`,
  counted: "Checks that gave a download list, plus failures caused by the service or the site.",
  notCounted:
    "Failures caused by the link, such as private, removed, age restricted or non video links. These are reported apart as linkProblems7d.",
  minimumChecks: MIN_CHECKS,
  thresholds: { workingAtOrAbove: WORKING_AT, mostlyFailingBelow: FAILING_BELOW },
};

export function statusJson(report: HealthReport, changes: StatusChange[], base: string) {
  return {
    generatedAt: iso(report.generatedAt),
    dataFrom: iso(report.dataFrom),
    method: STATUS_METHOD,
    platforms: report.platforms.map((p) => platformJson(p, base)),
    recentChanges: changes.slice(0, 20).map((c) => ({ at: iso(c.t), platform: c.slug, from: c.from, to: c.to })),
    humanPage: `${base}/status`,
  };
}
