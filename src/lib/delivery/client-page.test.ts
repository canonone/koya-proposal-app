import { describe, expect, it } from "vitest";
import { intake } from "../generation/fixtures";
import { SECTION_KEYS } from "../generation/types";
import { FakeDeliveryStore, TOKEN } from "./fake-store";
import { loadClientPage } from "./client-page";

const NOW = () => new Date("2027-03-01T12:00:00Z");

describe("client page data", () => {
  it("shows the section versions recorded at approval, not newer ones", async () => {
    const store = new FakeDeliveryStore(intake, "approved");
    store.addVersion("pricing", "NEWER pricing text that was never approved.");
    store.addVersion("introduction", "NEWER introduction.");

    const page = await loadClientPage(store, TOKEN, NOW);

    expect(page.kind).toBe("ok");
    if (page.kind !== "ok") return;
    expect(page.sections.map((s) => s.key)).toEqual([...SECTION_KEYS]);
    expect(page.sections.find((s) => s.key === "pricing")!.content).toBe("Original pricing text.");
    expect(page.sections.find((s) => s.key === "introduction")!.content).toBe("Original introduction text.");
    expect(JSON.stringify(page)).not.toContain("NEWER");
  });

  it("has the title, the prepared-by line and the approval date", async () => {
    const page = await loadClientPage(new FakeDeliveryStore(intake, "approved"), TOKEN, NOW);
    expect(page).toMatchObject({
      kind: "ok", title: `Proposal for ${intake.company_name}`,
      preparedBy: `Prepared by ${intake.salesperson_name}, Koya Talent`, date: "2 January 2027",
    });
  });

  it("hides internal data: no gaps, warnings, dismissals, comments, materials or other intake fields", async () => {
    const store = new FakeDeliveryStore(intake, "approved");
    store.proposal.gaps = [{ type: "unsupported_number", section: "pricing", value: "$1", message: "SECRET-WARNING", dismissed: { reason: "SECRET-REASON", by: "u", at: "t" } }];
    store.proposal.approval_comment = "SECRET-COMMENT";
    store.materials = [{ name: "notes.txt", text: "SECRET-MATERIAL" }];

    const page = await loadClientPage(store, TOKEN, NOW);

    expect(Object.keys(page).sort()).toEqual(["date", "kind", "preparedBy", "sections", "title"]);
    const json = JSON.stringify(page);
    for (const secret of ["SECRET-WARNING", "SECRET-REASON", "SECRET-COMMENT", "SECRET-MATERIAL", intake.client_email, intake.estimated_pricing ?? "", intake.client_needs_summary ?? "", "share_token", "created_by"]) {
      if (secret) expect(json).not.toContain(secret);
    }
    for (const s of (page as { sections: object[] }).sections) expect(Object.keys(s).sort()).toEqual(["content", "key", "title"]);
  });

  it.each(["approved", "sending", "sent", "send_failed"])("is available when the status is %s", async (status) => {
    expect((await loadClientPage(new FakeDeliveryStore(intake, status), TOKEN, NOW)).kind).toBe("ok");
  });

  it.each(["draft", "pending_approval", "changes_requested"])("is unavailable, with no data, when the status is %s", async (status) => {
    expect(await loadClientPage(new FakeDeliveryStore(intake, status), TOKEN, NOW)).toEqual({ kind: "unavailable" });
  });

  it("is unavailable for an unknown token and for a malformed one", async () => {
    const store = new FakeDeliveryStore(intake, "approved");
    expect(await loadClientPage(store, "f".repeat(48), NOW)).toEqual({ kind: "unavailable" });
    expect(await loadClientPage(store, "short", NOW)).toEqual({ kind: "unavailable" });
    expect(await loadClientPage(store, "../../etc/passwd", NOW)).toEqual({ kind: "unavailable" });
  });

  it("shows a clear error and writes a 'document' failure event when the approved version is missing", async () => {
    const store = new FakeDeliveryStore(intake, "approved");
    store.sections = store.sections.filter((s) => s.section_key !== "timeline"); // approved version gone

    const page = await loadClientPage(store, TOKEN, NOW);

    expect(page.kind).toBe("error");
    expect((page as { message: string }).message).toMatch(/could not be displayed/);
    expect((page as { message: string }).message).not.toMatch(/Timeline|version/); // no internals for the client
    const ev = store.events.filter((e) => e.step === "document" && e.outcome === "failure");
    expect(ev).toHaveLength(1);
    expect(ev[0].message).toMatch(/Approved version 1 of the "Timeline" section is missing/);
    expect(ev[0].actorId).toBeNull();
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "document" });
  });

  it("an earlier 'document' error is cleared when the page renders again; other errors are left alone", async () => {
    const a = new FakeDeliveryStore(intake, "approved");
    (a.proposal as Record<string, unknown>).last_error = { step: "document", message: "x", at: "t" };
    expect((await loadClientPage(a, TOKEN, NOW)).kind).toBe("ok");
    expect((a.proposal as Record<string, unknown>).last_error).toBeNull();
    expect(a.events.filter((e) => e.step === "document" && e.outcome === "success")).toHaveLength(1);

    const b = new FakeDeliveryStore(intake, "approved");
    (b.proposal as Record<string, unknown>).last_error = { step: "send", message: "smtp", at: "t" };
    await loadClientPage(b, TOKEN, NOW);
    expect((b.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "send" });
  });

  it("shows an error and logs it when there is no approval record", async () => {
    const store = new FakeDeliveryStore(intake, "approved");
    store.events = [];
    expect((await loadClientPage(store, TOKEN, NOW)).kind).toBe("error");
    expect(store.events.filter((e) => e.step === "document" && e.outcome === "failure")).toHaveLength(1);
  });
});
