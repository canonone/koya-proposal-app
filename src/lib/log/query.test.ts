import { describe, expect, it } from "vitest";
import { applyPlan, buildLogPlan, cleanSearch, logHref, PAGE_SIZE, parseLogParams, searchFilter, splitPage } from "./query";

const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("parseLogParams", () => {
  it("defaults: events tab, page 1, all outcomes, no step, no search", () => {
    expect(parseLogParams({})).toEqual({ tab: "events", page: 1, outcome: "all", step: null, q: "", proposalId: null });
  });
  it("reads valid values", () => {
    expect(parseLogParams({ tab: "attempts", page: "3", outcome: "failure", step: "send", q: " Acme ", proposal: UUID.toUpperCase() }))
      .toEqual({ tab: "attempts", page: 3, outcome: "failure", step: "send", q: "Acme", proposalId: UUID });
  });
  it("falls back to safe defaults for bad input", () => {
    const f = parseLogParams({ tab: "x", page: "-4", outcome: "weird", step: "drop table", proposal: "not-a-uuid" });
    expect(f).toEqual({ tab: "events", page: 1, outcome: "all", step: null, q: "", proposalId: null });
    expect(parseLogParams({ page: "abc" }).page).toBe(1);
    expect(parseLogParams({ page: "99999999" }).page).toBe(10_000);
  });
  it("takes the first value when a parameter is repeated", () => {
    expect(parseLogParams({ outcome: ["failure", "all"] }).outcome).toBe("failure");
  });
});

describe("cleanSearch", () => {
  it("removes characters that would break the filter or act as wildcards", () => {
    expect(cleanSearch('a,b(c)%_"\'d')).toBe("a b c d");
    expect(searchFilter(cleanSearch("Acme, Ltd)"))).toBe("client_name.ilike.%Acme Ltd%,company_name.ilike.%Acme Ltd%");
  });
  it("limits the length", () => expect(cleanSearch("x".repeat(500))).toHaveLength(80));
});

describe("buildLogPlan", () => {
  const base = parseLogParams({});
  it("no filters: newest first, page 1 asks for 51 rows (to know if there is a next page)", () => {
    const plan = buildLogPlan(base, null, true);
    expect(plan).toEqual({ eq: [], inList: null, empty: false, from: 0, to: PAGE_SIZE });
  });
  it("paging: page 3 starts at row 100", () => {
    const plan = buildLogPlan({ ...base, page: 3 }, null, true);
    expect([plan.from, plan.to]).toEqual([100, 150]);
  });
  it("filters: failures only, a step, one proposal", () => {
    const plan = buildLogPlan({ ...base, outcome: "failure", step: "generate", proposalId: UUID }, null, true);
    expect(plan.eq).toEqual([["outcome", "failure"], ["step", "generate"], ["proposal_id", UUID]]);
  });
  it("send attempts have no step column, so a step is ignored there", () => {
    expect(buildLogPlan({ ...base, step: "send" }, null, false).eq).toEqual([]);
  });
  it("a search becomes proposal_id IN (matching ids); no matching proposal means an empty result without querying", () => {
    expect(buildLogPlan({ ...base, q: "acme" }, ["p1", "p2"], true).inList).toEqual({ column: "proposal_id", values: ["p1", "p2"] });
    const none = buildLogPlan({ ...base, q: "zzz" }, [], true);
    expect(none.empty).toBe(true);
    expect(none.inList).toBeNull();
  });
});

describe("applyPlan and splitPage", () => {
  it("applies the filters, the id list, newest-first order and the range, in order", () => {
    const calls: unknown[][] = [];
    const chain = {
      eq(c: string, v: string) { calls.push(["eq", c, v]); return chain; },
      in(c: string, v: string[]) { calls.push(["in", c, v]); return chain; },
      order(c: string, o: { ascending: boolean }) { calls.push(["order", c, o.ascending]); return chain; },
      range(a: number, b: number) { calls.push(["range", a, b]); return chain; },
    };
    const f = parseLogParams({ outcome: "failure", step: "send", page: "2", q: "acme" });
    applyPlan(chain, buildLogPlan(f, ["p9"], true));
    expect(calls).toEqual([
      ["eq", "outcome", "failure"], ["eq", "step", "send"], ["in", "proposal_id", ["p9"]],
      ["order", "created_at", false], ["range", 50, 100],
    ]);
  });
  it("51 rows means a next page exists and only 50 are shown; 50 or fewer means no next page", () => {
    const rows = Array.from({ length: 51 }, (_, i) => i);
    expect(splitPage(rows)).toMatchObject({ hasNext: true });
    expect(splitPage(rows).rows).toHaveLength(50);
    expect(splitPage(rows.slice(0, 50)).hasNext).toBe(false);
    expect(splitPage([]).rows).toEqual([]);
  });
});

describe("logHref", () => {
  it("leaves defaults out and keeps filters", () => {
    expect(logHref(parseLogParams({}))).toBe("/log");
    expect(logHref(parseLogParams({ outcome: "failure", page: "2", proposal: UUID }), { page: 3 })).toBe(`/log?outcome=failure&proposal=${UUID}&page=3`);
  });
});
