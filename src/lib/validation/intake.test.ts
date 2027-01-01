import { describe, expect, it } from "vitest";
import { validateIntake, isValidDate } from "./intake";

const complete = {
  client_name: "Jane Doe",
  client_email: "jane@acme.com",
  company_name: "Acme",
  date_of_call: "2026-05-01",
  salesperson_name: "Sam Seller",
  client_needs_summary: "Needs a website.",
  project_scope: "Five-page site.",
};

describe("validateIntake", () => {
  it("accepts required fields and reports blank optional ones as a notice", () => {
    const r = validateIntake(complete);
    expect(r.ok).toBe(true);
    expect(r.missingOptional).toContain("Estimated pricing");
    expect(r.missingOptional).toHaveLength(4);
  });

  it("rejects an empty form with one error per required field", () => {
    const r = validateIntake({});
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors)).toHaveLength(7);
  });

  it("treats whitespace-only as empty", () => {
    const r = validateIntake({ ...complete, client_name: "   " });
    expect(r.errors.client_name).toMatch(/required/);
  });

  it("rejects an invalid email", () => {
    expect(validateIntake({ ...complete, client_email: "not-an-email" }).errors.client_email).toBeDefined();
    expect(validateIntake({ ...complete, client_email: "a@b" }).errors.client_email).toBeDefined();
  });

  it("rejects impossible dates", () => {
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(validateIntake({ ...complete, date_of_call: "yesterday" }).errors.date_of_call).toBeDefined();
  });

  it("rejects over-long text", () => {
    const r = validateIntake({ ...complete, project_scope: "x".repeat(10_001) });
    expect(r.errors.project_scope).toMatch(/characters or fewer/);
  });

  it("ignores non-string values", () => {
    expect(validateIntake({ ...complete, client_name: 42 }).errors.client_name).toBeDefined();
  });
});
