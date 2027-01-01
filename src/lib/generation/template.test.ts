import { describe, expect, it } from "vitest";
import { buildFallbackSections, FALLBACK_LABEL } from "./template";
import { intake } from "./fixtures";
import { SECTION_KEYS } from "./types";

describe("buildFallbackSections", () => {
  it("builds the six sections in order, each starting with the label", () => {
    const s = buildFallbackSections(intake);
    expect(s.map((x) => x.key)).toEqual([...SECTION_KEYS]);
    for (const x of s) expect(x.content.split("\n")[0]).toBe(FALLBACK_LABEL);
  });
  it("fills the template from the intake fields", () => {
    const by = Object.fromEntries(buildFallbackSections(intake).map((s) => [s.key, s.content]));
    expect(by.introduction).toContain("Acme Ltd");
    expect(by.introduction).toContain("Acme needs a new marketing website.");
    expect(by.introduction).toContain("Generate more leads.");
    expect(by.proposed_solution).toContain("A five page website with a contact form.");
    expect(by.timeline).toContain("Six weeks, starting 2026-06-01.");
    expect(by.pricing).toContain("$5,000 fixed price.");
    expect(by.deliverables).toContain("Design and development.");
  });
  it("turns missing fields into [TO CONFIRM: field]", () => {
    const by = Object.fromEntries(
      buildFallbackSections({ ...intake, estimated_pricing: null, proposed_timeline: "  ", goals_and_objectives: null })
        .map((s) => [s.key, s.content]),
    );
    expect(by.pricing).toContain("[TO CONFIRM: estimated_pricing]");
    expect(by.timeline).toContain("[TO CONFIRM: proposed_timeline]");
    expect(by.introduction).toContain("[TO CONFIRM: goals_and_objectives]");
  });
});
