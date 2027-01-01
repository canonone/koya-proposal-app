import { describe, expect, it } from "vitest";
import { aggregateUsage, byModel, parseRange, type UsageEvent } from "./usage";

const ev = (over: Partial<UsageEvent> & { details?: UsageEvent["details"] }): UsageEvent => ({
  step: "generate", outcome: "success", actor_id: "u1", created_at: "2027-01-02T10:00:00Z",
  details: { model: "m1", input_tokens: 100, output_tokens: 50 }, ...over,
});

describe("usage report", () => {
  it("groups calls, tokens, fallbacks and failures by model", () => {
    const rows = aggregateUsage([
      ev({}), ev({ step: "regenerate", details: { model: "m1", input_tokens: 10, output_tokens: 5 } }),
      ev({ details: { model: "m2", input_tokens: 1, output_tokens: 1, used_fallback: true } }),
      ev({ outcome: "failure", details: { model: "m2" } }),
      ev({ step: "edit" }), // not a Claude call
    ], byModel);
    expect(rows).toEqual([
      { key: "m1", calls: 2, inputTokens: 110, outputTokens: 55, fallbacks: 0, failures: 0 },
      { key: "m2", calls: 2, inputTokens: 1, outputTokens: 1, fallbacks: 1, failures: 1 },
    ]);
  });

  it("groups by person", () => {
    const rows = aggregateUsage([ev({ actor_id: "a" }), ev({ actor_id: "a" }), ev({ actor_id: "b" })], (e) => e.actor_id ?? "?");
    expect(rows.map((r) => [r.key, r.calls])).toEqual([["a", 2], ["b", 1]]);
  });

  it("defaults to the last 7 days (inclusive) and ignores bad dates", () => {
    const now = new Date("2027-01-10T15:00:00Z");
    expect(parseRange({}, now)).toMatchObject({ from: "2027-01-04", to: "2027-01-10", fromIso: "2027-01-04T00:00:00.000Z", toExclusiveIso: "2027-01-11T00:00:00.000Z" });
    expect(parseRange({ from: "garbage", to: "2027-13-99" }, now).from).toBe("2027-01-04");
    expect(parseRange({ from: "2027-01-09", to: "2027-01-02" }, now)).toMatchObject({ from: "2027-01-02", to: "2027-01-09" });
  });
});
