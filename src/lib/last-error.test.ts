import { describe, expect, it, vi } from "vitest";
import { intake } from "./generation/fixtures";
import type { CallModel } from "./generation/types";
import { clearLastError, formatUtc, isClearedBy } from "./last-error";
import { FakeDeliveryStore } from "./delivery/fake-store";
import { sendToClient } from "./delivery/service";
import { APPROVER, FakeStore, OWNER } from "./sections/fake-store";
import { regenerateSection, saveManualEdit, updateIntake, type Deps } from "./sections/service";
import { approveProposal, requestChanges, submitForApproval } from "./approval/service";

const err = (step: string) => ({ step, message: `${step} failed`, at: "2027-01-01T00:00:00Z" });
const lastError = (s: FakeStore) => (s.proposal as { last_error?: unknown }).last_error;
const NOW = () => new Date("2027-01-02T10:00:00Z");
const reply = JSON.stringify({ content_md: "Rewritten text." });
const model = () => vi.fn<CallModel>().mockResolvedValue({ text: reply, model: "m", inputTokens: 1, outputTokens: 1, stopReason: "end_turn" });

describe("last_error helpers", () => {
  it("clears only when the SAME step succeeds", () => {
    for (const step of ["generate", "regenerate", "submit", "send", "edit", "intake", "document"]) {
      expect(isClearedBy(err(step), step)).toBe(true);
      expect(clearLastError(err(step), step)).toEqual({ last_error: null });
      expect(clearLastError(err(step), "something_else")).toEqual({});
    }
  });
  it("approve and request-changes resolve each other", () => {
    expect(isClearedBy(err("approve"), "reject")).toBe(true);
    expect(isClearedBy(err("reject"), "approve")).toBe(true);
    expect(isClearedBy(err("submit"), "approve")).toBe(false);
  });
  it("nothing to clear when there is no error", () => {
    expect(clearLastError(null, "send")).toEqual({});
    expect(clearLastError(undefined, "send")).toEqual({});
    expect(clearLastError({}, "send")).toEqual({});
  });
  it("formats the time for the banner", () => {
    expect(formatUtc("2027-01-02T10:05:59Z")).toBe("2027-01-02 10:05 UTC");
    expect(formatUtc("junk")).toBe("junk");
    expect(formatUtc(undefined)).toBe("");
  });
});

describe("last_error is cleared by the next success of the same step, and only then", () => {
  it("regenerate: a manual edit leaves a regenerate error; the next regenerate clears it", async () => {
    const store = new FakeStore(intake);
    const deps: Deps = { store, callModel: model(), now: NOW };
    (store.proposal as Record<string, unknown>).last_error = err("regenerate");

    await saveManualEdit(deps, OWNER, "p1", "timeline", "Edited by hand.");
    expect(lastError(store)).toEqual(err("regenerate")); // a different step succeeded: still shown

    await regenerateSection(deps, OWNER, "p1", "timeline", "shorter");
    expect(lastError(store)).toBeNull();
  });

  it("edit: a manual edit clears an edit error", async () => {
    const store = new FakeStore(intake);
    (store.proposal as Record<string, unknown>).last_error = err("edit");
    await saveManualEdit({ store, callModel: model(), now: NOW }, OWNER, "p1", "timeline", "Edited by hand.");
    expect(lastError(store)).toBeNull();
  });

  it("intake: a successful intake edit clears an intake error but not a generate error", async () => {
    const a = new FakeStore(intake);
    (a.proposal as Record<string, unknown>).last_error = err("intake");
    await updateIntake({ store: a, callModel: model(), now: NOW }, OWNER, "p1", { ...intake, client_name: "Changed Name" });
    expect(lastError(a)).toBeNull();

    const b = new FakeStore(intake);
    (b.proposal as Record<string, unknown>).last_error = err("generate");
    await updateIntake({ store: b, callModel: model(), now: NOW }, OWNER, "p1", { ...intake, client_name: "Changed Name" });
    expect(lastError(b)).toEqual(err("generate"));
  });

  it("submit: a successful submit clears a submit error but keeps a generate error", async () => {
    const a = new FakeStore(intake);
    (a.proposal as Record<string, unknown>).last_error = err("submit");
    await submitForApproval({ store: a, now: NOW }, OWNER, "p1");
    expect(lastError(a)).toBeNull();

    const b = new FakeStore(intake);
    (b.proposal as Record<string, unknown>).last_error = err("generate");
    await submitForApproval({ store: b, now: NOW }, OWNER, "p1");
    expect(lastError(b)).toEqual(err("generate"));
  });

  it("approve / reject: either decision clears a decision error, not a submit error", async () => {
    const a = new FakeStore(intake, "pending_approval");
    (a.proposal as Record<string, unknown>).last_error = err("approve");
    await requestChanges({ store: a, now: NOW }, APPROVER, "p1", "Please fix the price.");
    expect(lastError(a)).toBeNull();

    const b = new FakeStore(intake, "pending_approval");
    (b.proposal as Record<string, unknown>).last_error = err("submit");
    await approveProposal({ store: b, now: NOW }, APPROVER, "p1", "");
    expect(lastError(b)).toEqual(err("submit"));
  });

  it("send: a successful send clears a send error but not a document error", async () => {
    const mk = (step: string) => {
      const store = new FakeDeliveryStore(intake, "send_failed");
      store.dbNow = NOW;
      (store.proposal as Record<string, unknown>).last_error = err(step);
      const sendEmail = vi.fn().mockResolvedValue({ provider: "mailtrap", messageId: "m" });
      return { store, run: () => sendToClient({ store, sendEmail, provider: "mailtrap", baseUrl: "https://app.test", now: NOW }, OWNER, "p1") };
    };
    const a = mk("send"); await a.run();
    expect(lastError(a.store)).toBeNull();
    const b = mk("document"); await b.run();
    expect(lastError(b.store)).toEqual(err("document"));
  });
});
