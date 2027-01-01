import { describe, expect, it } from "vitest";
import { checkNumbers, scanPlaceholders } from "./checks";

const source = "Budget is $5,000. Call was on 2026-05-01. Timeline: 6 weeks, starting 2026-06-01. Contact 15% margin.";

describe("scanPlaceholders", () => {
  it("finds each distinct placeholder once", () => {
    const f = scanPlaceholders("pricing", "Cost: [TO CONFIRM: estimated_pricing]. Again [TO CONFIRM: estimated_pricing]. And [TO CONFIRM: proposed_timeline]");
    expect(f.map((x) => x.type === "gap" && x.field)).toEqual(["estimated_pricing", "proposed_timeline"]);
  });
  it("finds nothing in clean text", () => {
    expect(scanPlaceholders("intro", "Hello there")).toEqual([]);
  });
});

describe("checkNumbers", () => {
  it("passes a supported amount, however it is formatted", () => {
    expect(checkNumbers("pricing", "The cost is $5000 (USD 5,000).", source)).toEqual([]);
    expect(checkNumbers("pricing", "About 5k in total.", source)).toEqual([]);
  });
  it("flags an invented price", () => {
    const f = checkNumbers("pricing", "The total is $12,500.", source);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "unsupported_number", section: "pricing", value: "$12,500" });
  });
  it("flags an invented percentage and duration in digits", () => {
    expect(checkNumbers("timeline", "We give a 20% discount over 12 weeks.", source).map((f) => f.type === "unsupported_number" && f.value))
      .toEqual(["20%", "12"]);
  });
  it("passes supported numbers (6 weeks, 15%)", () => {
    expect(checkNumbers("timeline", "6 weeks, with a 15% margin.", source)).toEqual([]);
  });
  it("ignores markdown list numbering and heading numbers", () => {
    const md = "## 3. Deliverables\n\n1. Design\n2. Build\n3) Launch\n   10. Nested";
    expect(checkNumbers("deliverables", md, source)).toEqual([]);
  });
  it("matches a date written in another format", () => {
    expect(checkNumbers("timeline", "Starting June 1, 2026 and following our call on 1 May 2026.", source)).toEqual([]);
  });
  it("flags an invented date", () => {
    const f = checkNumbers("timeline", "Delivery on July 15, 2026.", source);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "unsupported_number", value: "July 15, 2026" });
  });
  it("ignores numbers inside [TO CONFIRM] placeholders", () => {
    expect(checkNumbers("pricing", "[TO CONFIRM: price for 99 units]", source)).toEqual([]);
  });
  it("does not check number words (documented limit)", () => {
    expect(checkNumbers("timeline", "Done in twelve weeks.", source)).toEqual([]);
  });
});

describe("unknown placeholder names", () => {
  it("stores a non-intake name as other_placeholder, and an intake name as gap", () => {
    const f = scanPlaceholders("next_steps", "Kickoff: [TO CONFIRM: kickoff_date]. Price: [TO CONFIRM: estimated_pricing].");
    expect(f).toEqual([
      expect.objectContaining({ type: "other_placeholder", field: "kickoff_date" }),
      expect.objectContaining({ type: "gap", field: "estimated_pricing" }),
    ]);
  });
});

describe("Pricing section amounts", () => {
  const src = "Estimated pricing: $12,000 fixed price.\nMaterial says the client once paid $7,500 to a rival and 40 staff.";
  const opts = { estimatedPricing: "$12,000 fixed price" };

  it("flags a price that is only in a material, with the pricing-field message", () => {
    const f = checkNumbers("pricing", "The cost is $7,500.", src, opts);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ type: "unsupported_number", section: "pricing", value: "$7,500" });
    expect((f[0] as { message: string }).message).toMatch(/estimated pricing field/);
  });
  it("does not flag the same amount in another section (materials count as supported there)", () => {
    expect(checkNumbers("proposed_solution", "A rival charged $7,500.", src, opts)).toEqual([]);
  });
  it("accepts the amount from the estimated pricing field in any format", () => {
    expect(checkNumbers("pricing", "Total: $12,000 (12000 USD).", src, opts)).toEqual([]);
  });
  it("flags any amount when the estimated pricing field is blank", () => {
    expect(checkNumbers("pricing", "Total: $12,000.", src, { estimatedPricing: null })).toHaveLength(1);
  });
  it("still applies the normal rule to non-currency numbers in Pricing", () => {
    expect(checkNumbers("pricing", "Payable within 40 days.", src, opts)).toEqual([]); // 40 is in the material
    expect(checkNumbers("pricing", "Payable within 45 days.", src, opts)).toHaveLength(1);
  });
});
