import { describe, expect, it } from "vitest";
import { buildClientEmail } from "./template";

const input = { companyName: "Bright Logistics Ltd", clientName: "Amara Okoye", salespersonName: "Sam Seller", link: "https://app.example.test/p/abc123" };

describe("client email", () => {
  it("has the subject, the proposal link, the client name and the salesperson name in both versions", () => {
    const e = buildClientEmail(input);
    expect(e.subject).toBe("Proposal for Bright Logistics Ltd");
    for (const body of [e.text, e.html]) {
      expect(body).toContain("https://app.example.test/p/abc123");
      expect(body).toContain("Amara Okoye");
      expect(body).toContain("Sam Seller");
      expect(body).toContain("Koya Talent");
    }
    expect(e.text).toMatch(/^Hi Amara Okoye,/);
    expect(e.html).toContain('<a href="https://app.example.test/p/abc123">');
  });

  it("escapes HTML in names so the email cannot be injected with markup", () => {
    const e = buildClientEmail({ ...input, clientName: '<script>alert("x")</script>', salespersonName: "A & B" });
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.html).toContain("A &amp; B");
    expect(e.text).toContain("<script>"); // plain text is not HTML
  });
});
