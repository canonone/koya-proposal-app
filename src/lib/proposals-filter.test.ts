import { describe, expect, it } from "vitest";
import { cleanSearch, listHref, listSearchFilter, parseListParams } from "./proposals-filter";

describe("proposals list filters", () => {
  it("accepts a known status and a search text", () => {
    expect(parseListParams({ q: "  Acme  ", status: "approved" })).toEqual({ q: "Acme", status: "approved" });
  });
  it("drops unknown statuses and array values", () => {
    expect(parseListParams({ status: "hacked" }).status).toBeNull();
    expect(parseListParams({ q: ["a", "b"], status: ["draft"] })).toEqual({ q: "", status: null });
  });
  it("removes characters that could break the or() filter and caps the length", () => {
    expect(cleanSearch("a,b)(c%d*e\\f_g\"h'i")).toBe("a b c d e f g h i");
    expect(cleanSearch("x".repeat(200))).toHaveLength(80);
    expect(listSearchFilter(cleanSearch("Acme, Inc"))).toBe("client_name.ilike.%Acme Inc%,company_name.ilike.%Acme Inc%");
  });
  it("builds links that keep the other filter", () => {
    expect(listHref({ q: "acme", status: null }, { status: "draft" })).toBe("/proposals?q=acme&status=draft");
    expect(listHref({ q: "acme", status: "draft" }, { status: null })).toBe("/proposals?q=acme");
    expect(listHref({ q: "", status: null }, {})).toBe("/proposals");
  });
});
