// Usage report for the admin: Claude calls from the generate and regenerate events.

export type UsageEvent = {
  step: string; outcome: string; actor_id: string | null; created_at: string;
  details: { model?: string | null; input_tokens?: number; output_tokens?: number; used_fallback?: boolean } | null;
};
export type UsageRow = { key: string; calls: number; inputTokens: number; outputTokens: number; fallbacks: number; failures: number };

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string | undefined) => !!s && DATE_RE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Date range from the URL (YYYY-MM-DD, inclusive). Default: the last 7 days including today. `toExclusive` is the day after `to`. */
export function parseRange(p: { from?: string; to?: string }, now: Date): { from: string; to: string; fromIso: string; toExclusiveIso: string } {
  let to = validDate(p.to) ? p.to! : ymd(now);
  let from = validDate(p.from) ? p.from! : ymd(new Date(new Date(`${to}T00:00:00Z`).getTime() - 6 * DAY_MS));
  if (from > to) [from, to] = [to, from];
  return {
    from, to,
    fromIso: `${from}T00:00:00.000Z`,
    toExclusiveIso: new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY_MS).toISOString(),
  };
}

/** Only generate and regenerate events count. `keyOf` decides the grouping (model or person). */
export function aggregateUsage(events: UsageEvent[], keyOf: (e: UsageEvent) => string): UsageRow[] {
  const rows = new Map<string, UsageRow>();
  for (const e of events) {
    if (e.step !== "generate" && e.step !== "regenerate") continue;
    const key = keyOf(e);
    const r = rows.get(key) ?? { key, calls: 0, inputTokens: 0, outputTokens: 0, fallbacks: 0, failures: 0 };
    r.calls++;
    r.inputTokens += Number(e.details?.input_tokens) || 0;
    r.outputTokens += Number(e.details?.output_tokens) || 0;
    if (e.details?.used_fallback) r.fallbacks++;
    if (e.outcome === "failure") r.failures++;
    rows.set(key, r);
  }
  return [...rows.values()].sort((a, b) => b.calls - a.calls || a.key.localeCompare(b.key));
}

export const byModel = (e: UsageEvent) => e.details?.model || "(no model)";
