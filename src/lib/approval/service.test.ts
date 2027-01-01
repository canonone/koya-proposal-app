import { describe, expect, it, vi } from "vitest";
import { intake } from "../generation/fixtures";
import { SECTION_KEYS, type CallModel, type Finding } from "../generation/types";
import { APPROVER, APPROVER_2, FakeStore, OTHER_SALESPERSON, OWNER } from "../sections/fake-store";
import { saveManualEdit, type Deps } from "../sections/service";
import {
  ALREADY_HANDLED, approveProposal, ApprovalError, findBlockers, requestChanges, submitForApproval,
  type ApprovalDeps,
} from "./service";

const gap = (section: string, field: string): Finding => ({ type: "gap", section, field, message: `Needs confirmation: ${field}` });
const num = (section: string, value: string, dismissed?: { reason: string | null; by: string; at: string }): Finding =>
  ({ type: "unsupported_number", section, value, message: `"${value}" is not in the intake`, ...(dismissed ? { dismissed } : {}) });
const note = (section: string, field: string): Finding => ({ type: "other_placeholder", section, field, message: `Placeholder "${field}"` });
const DISMISSED = { reason: "Agreed on the call", by: OWNER.id, at: "2027-01-02T09:00:00Z" };

function setup(status = "draft", gaps: Finding[] = []) {
  const store = new FakeStore(intake, status, gaps);
  const deps: ApprovalDeps = { store, now: () => new Date("2027-01-02T10:00:00Z") };
  return { store, deps };
}
const refusal = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e as ApprovalError; }
  throw new Error("expected a refusal");
};
const setText = (s: FakeStore, key: string, text: string) => { s.current(key).content = text; };
const events = (s: FakeStore, step: string, outcome?: string) => s.events.filter((e) => e.step === step && (!outcome || e.outcome === outcome));

describe("submit for approval", () => {
  it("is blocked by an open gap and names the section", async () => {
    const { store, deps } = setup("draft", [gap("pricing", "estimated_pricing")]);
    setText(store, "pricing", "Price: [TO CONFIRM: estimated_pricing]");
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e.code).toBe("blocked");
    expect(e.step).toBe("submit");
    expect(e.message).toContain("Pricing");
    expect(e.message).toContain("[TO CONFIRM: estimated_pricing]");
    expect(store.proposal.status).toBe("draft");
    expect(store.proposal.approval_round).toBe(0);
  });

  it("is blocked by a placeholder in the text even if the stored gap list is stale", async () => {
    const { store, deps } = setup();
    store.current("timeline").content = "Start soon. [TO CONFIRM: proposed_timeline]";
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e.code).toBe("blocked");
    expect(e.message).toContain("Timeline");
    expect(e.message).toContain("proposed_timeline");
  });

  it("is blocked by an undismissed unsupported number and lists every blocker with its section", async () => {
    const { store, deps } = setup("draft", [num("pricing", "$99,999"), gap("timeline", "proposed_timeline")]);
    setText(store, "pricing", "The total is $99,999.");
    setText(store, "timeline", "Start soon. [TO CONFIRM: proposed_timeline]");
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e.message).toMatch(/2 items are blocking/);
    expect(e.message).toMatch(/- Timeline: open gap/);
    expect(e.message).toMatch(/- Pricing: unsupported number "\$99,999"/);
    expect(e.message.indexOf("Timeline")).toBeLessThan(e.message.indexOf("Pricing")); // proposal order
  });

  it("is allowed with a dismissed number and with an other_placeholder", async () => {
    const { store, deps } = setup("draft", [num("pricing", "$99,999", DISMISSED), note("introduction", "kickoff venue")]);
    setText(store, "pricing", "The total is $99,999.");
    setText(store, "introduction", "Welcome. [TO CONFIRM: kickoff venue]");
    const r = await submitForApproval(deps, { ...OWNER, email: "owner@example.test" }, "p1");
    expect(r.round).toBe(1);
    expect(store.proposal.status).toBe("pending_approval");
    expect(store.proposal.approval_round).toBe(1);
  });

  it("records the current version of each section in the submit event and clears last_error", async () => {
    const { store, deps } = setup("changes_requested");
    store.proposal = { ...store.proposal, approval_round: 1 };
    (store.proposal as Record<string, unknown>).last_error = { step: "edit", message: "old", at: "x" };
    await saveManualEdit({ store, callModel: vi.fn<CallModel>(), now: deps.now } as Deps, OWNER, "p1", "pricing", "New pricing text.");

    await submitForApproval(deps, OWNER, "p1");

    const ev = events(store, "submit", "success");
    expect(ev).toHaveLength(1);
    expect(ev[0].details).toMatchObject({ round: 2, versions: { pricing: 2, introduction: 1, timeline: 1 } });
    expect((store.proposal as Record<string, unknown>).last_error).toBeNull();
    expect(store.proposal.approval_round).toBe(2);
  });

  it("is refused for a non-owner, an approver, and a wrong status, each with a failure event", async () => {
    for (const actor of [OTHER_SALESPERSON, APPROVER]) {
      const { store, deps } = setup();
      expect((await refusal(submitForApproval(deps, actor, "p1"))).code).toBe("forbidden");
      expect(store.proposal.status).toBe("draft");
      expect(events(store, "submit", "failure")).toHaveLength(1);
    }
    for (const status of ["pending_approval", "approved", "sending", "sent", "send_failed"]) {
      const { store, deps } = setup(status);
      const e = await refusal(submitForApproval(deps, OWNER, "p1"));
      expect(e.code).toBe("status");
      expect(store.proposal.status).toBe(status);
    }
  });

  it("is refused while a section has no current version", async () => {
    const { store, deps } = setup();
    store.sections = store.sections.filter((s) => s.section_key !== "deliverables");
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e.code).toBe("blocked");
    expect(e.message).toContain("Deliverables");
  });

  it("a blocked submit writes a failure event and sets last_error; a permission refusal does not set last_error", async () => {
    const a = setup("draft", [gap("pricing", "estimated_pricing")]);
    setText(a.store, "pricing", "Price: [TO CONFIRM: estimated_pricing]");
    await refusal(submitForApproval(a.deps, OWNER, "p1"));
    expect(events(a.store, "submit", "failure")).toHaveLength(1);
    expect((a.store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "submit" });

    const b = setup();
    await refusal(submitForApproval(b.deps, OTHER_SALESPERSON, "p1"));
    expect((b.store.proposal as Record<string, unknown>).last_error).toBeUndefined();
  });

  it("a database error is recorded as a failure with the real message and last_error", async () => {
    const { store, deps } = setup();
    store.transition = async () => { throw new Error("connection reset by peer"); };
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e).toMatchObject({ code: "failed", step: "submit", message: "connection reset by peer" });
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "submit", message: "connection reset by peer" });
    expect(events(store, "submit", "failure")[0].message).toBe("connection reset by peer");
    expect(store.proposal.status).toBe("draft");
  });

  it("two quick submits: one wins and the round goes up once", async () => {
    const { store, deps } = setup();
    const results = await Promise.allSettled([submitForApproval(deps, OWNER, "p1"), submitForApproval(deps, OWNER, "p1")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(store.proposal.approval_round).toBe(1);
    expect(events(store, "submit", "success")).toHaveLength(1);
  });
});

describe("re-check on submit", () => {
  it("blocks a stale price left in Pricing after the intake price changed, and says the re-check found it", async () => {
    const { store, deps } = setup(); // no stored findings at all
    setText(store, "pricing", "Fixed price: $12,000.");
    store.proposal.estimated_pricing = "$15,000 fixed price."; // intake changed after generation

    const e = await refusal(submitForApproval(deps, OWNER, "p1"));

    expect(e.code).toBe("blocked");
    expect(e.message).toContain("Re-checked against the current intake: 1 new finding");
    expect(e.message).toContain("Pricing: unsupported number \"$12,000\"");
    expect(e.message).toMatch(/estimated pricing field/);
    expect(store.proposal.status).toBe("draft");
    expect(store.proposal.gaps).toEqual([expect.objectContaining({ type: "unsupported_number", section: "pricing", value: "$12,000" })]);
    expect(events(store, "submit", "failure")[0].details).toMatchObject({ recheck: { new_findings: 1, new: [{ section: "pricing", type: "unsupported_number", key: "$12,000" }] } });
  });

  it("keeps an unchanged dismissed finding (and its reason) dismissed, and records the re-check in the submit event", async () => {
    const { store, deps } = setup("draft", [num("pricing", "$99,999", DISMISSED)]);
    setText(store, "pricing", "The total is $99,999.");

    await submitForApproval(deps, OWNER, "p1");

    expect(store.proposal.status).toBe("pending_approval");
    expect(store.proposal.gaps).toEqual([expect.objectContaining({ value: "$99,999", dismissed: DISMISSED })]);
    expect(events(store, "submit", "success")[0].details).toMatchObject({
      recheck: { new_findings: 0, removed_findings: 0, kept_dismissals: 1 },
    });
  });

  it("drops a dismissal when its finding is gone, and a changed value is not covered by the old dismissal", async () => {
    const { store, deps } = setup("draft", [num("pricing", "$99,999", DISMISSED), num("timeline", "9 weeks", DISMISSED)]);
    setText(store, "pricing", "The total is $88,888."); // different value than the dismissed one
    // timeline no longer mentions "9 weeks"

    const e = await refusal(submitForApproval(deps, OWNER, "p1"));

    expect(e.message).toContain("1 new finding");
    expect(store.proposal.gaps).toEqual([expect.objectContaining({ value: "$88,888" })]);
    expect(store.proposal.gaps![0]).not.toHaveProperty("dismissed");
  });

  it("replaces a stale stored gap that is no longer in the text", async () => {
    const { store, deps } = setup("draft", [gap("pricing", "estimated_pricing")]); // text has no placeholder now
    await submitForApproval(deps, OWNER, "p1");
    expect(store.proposal.gaps).toEqual([]);
  });

  it("re-checks the other sections too, not just Pricing", async () => {
    const { store, deps } = setup();
    setText(store, "next_steps", "Kick-off on 2031-03-04.");
    const e = await refusal(submitForApproval(deps, OWNER, "p1"));
    expect(e.message).toContain("Next Steps");
  });
});

describe("findBlockers", () => {
  it("ignores other_placeholder and dismissed numbers", () => {
    const store = new FakeStore(intake);
    expect(findBlockers(store.sections, [note("timeline", "venue"), num("pricing", "1,000", DISMISSED)])).toEqual([]);
  });
});

describe("approve", () => {
  it("is refused for a salesperson (even the owner), for the creator, and for a wrong status", async () => {
    for (const actor of [OWNER, OTHER_SALESPERSON]) {
      const { store, deps } = setup("pending_approval");
      expect((await refusal(approveProposal(deps, actor, "p1", ""))).code).toBe("forbidden");
      expect(store.proposal.status).toBe("pending_approval");
    }

    const creator = setup("pending_approval");
    creator.store.proposal.created_by = APPROVER.id; // an approver who created it
    const e = await refusal(approveProposal(creator.deps, APPROVER, "p1", ""));
    expect(e.code).toBe("forbidden");
    expect(e.message).toMatch(/you created this proposal/i);
    expect(creator.store.proposal.status).toBe("pending_approval");

    for (const status of ["draft", "changes_requested", "sending", "sent"]) {
      const { store, deps } = setup(status);
      expect((await refusal(approveProposal(deps, APPROVER, "p1", ""))).code).toBe("status");
      expect(store.proposal.status).toBe(status);
    }
    const handled = setup("approved");
    expect((await refusal(approveProposal(handled.deps, APPROVER, "p1", ""))).message).toBe(ALREADY_HANDLED);
  });

  it("sets the approval fields and records the approved version numbers in the event", async () => {
    const { store, deps } = setup("pending_approval");
    store.proposal.approval_round = 1;
    store.sections.find((s) => s.section_key === "pricing")!.version = 3; // current pricing is version 3

    await approveProposal(deps, APPROVER, "p1", "  Looks good.  ");

    expect(store.proposal).toMatchObject({
      status: "approved", approved_by: APPROVER.id, approved_at: "2027-01-02T10:00:00.000Z", approval_comment: "Looks good.",
    });
    const ev = events(store, "approve", "success");
    expect(ev).toHaveLength(1);
    expect(ev[0].details).toMatchObject({
      round: 1, comment: "Looks good.", by_email: APPROVER.email,
      versions: { pricing: 3, introduction: 1, proposed_solution: 1, deliverables: 1, timeline: 1, next_steps: 1 },
    });
    expect(Object.keys((ev[0].details as { versions: object }).versions)).toEqual([...SECTION_KEYS]);
  });

  it("two concurrent approvals (same approver, or two approvers) give exactly one success", async () => {
    for (const pair of [[APPROVER, APPROVER], [APPROVER, APPROVER_2]]) {
      const { store, deps } = setup("pending_approval");
      const results = await Promise.allSettled(pair.map((a) => approveProposal(deps, a, "p1", "ok")));
      const ok = results.filter((r) => r.status === "fulfilled");
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(ok).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect((lost[0].reason as ApprovalError).message).toBe(ALREADY_HANDLED);
      expect(events(store, "approve", "success")).toHaveLength(1);
      expect(store.proposal.status).toBe("approved");
    }
  });

  it("an approve and a request-changes at the same moment: one wins, the other is told it was handled", async () => {
    const { store, deps } = setup("pending_approval");
    const results = await Promise.allSettled([
      approveProposal(deps, APPROVER, "p1", ""), requestChanges(deps, APPROVER_2, "p1", "Fix pricing"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
    expect((lost.reason as ApprovalError).message).toBe(ALREADY_HANDLED);
    expect(["approved", "changes_requested"]).toContain(store.proposal.status);
  });

  it("editing an approved proposal returns it to draft and clears the approval fields", async () => {
    const { store, deps } = setup("pending_approval");
    await approveProposal(deps, APPROVER, "p1", "Good");
    expect(store.proposal.status).toBe("approved");

    await saveManualEdit({ store, callModel: vi.fn<CallModel>(), now: deps.now } as Deps, OWNER, "p1", "timeline", "Changed text.");

    expect(store.proposal).toMatchObject({ status: "draft", approved_by: null, approved_at: null, approval_comment: null });
  });
});

describe("request changes", () => {
  it("is refused without a comment (or with only spaces) and changes nothing", async () => {
    for (const c of ["", "   \n "]) {
      const { store, deps } = setup("pending_approval");
      const e = await refusal(requestChanges(deps, APPROVER, "p1", c));
      expect(e).toMatchObject({ code: "validation", step: "reject" });
      expect(e.message).toMatch(/comment is required/i);
      expect(store.proposal.status).toBe("pending_approval");
    }
  });

  it("applies the same role, creator and status rules", async () => {
    const a = setup("pending_approval");
    expect((await refusal(requestChanges(a.deps, OWNER, "p1", "x"))).code).toBe("forbidden");
    const b = setup("pending_approval");
    b.store.proposal.created_by = APPROVER.id;
    expect((await refusal(requestChanges(b.deps, APPROVER, "p1", "x"))).code).toBe("forbidden");
    const c = setup("draft");
    expect((await refusal(requestChanges(c.deps, APPROVER, "p1", "x"))).code).toBe("status");
  });

  it("moves to changes_requested, stores the comment, logs it, and the owner can edit again", async () => {
    const { store, deps } = setup("pending_approval");
    const editDeps = { store, callModel: vi.fn<CallModel>(), now: deps.now } as Deps;
    // while pending, the owner cannot edit
    await expect(saveManualEdit(editDeps, OWNER, "p1", "pricing", "Sneaky edit.")).rejects.toThrow(/cannot be changed/);

    await requestChanges(deps, APPROVER, "p1", "Please confirm the price.");

    expect(store.proposal).toMatchObject({ status: "changes_requested", approval_comment: "Please confirm the price.", approved_by: null });
    const ev = events(store, "reject", "success");
    expect(ev).toHaveLength(1);
    expect(ev[0].details).toMatchObject({ comment: "Please confirm the price.", by_email: APPROVER.email });

    const saved = await saveManualEdit(editDeps, OWNER, "p1", "pricing", "Fixed price, as agreed with the client.");
    expect(saved.section.version).toBe(2);
    expect(store.proposal.status).toBe("changes_requested");

    // and the owner can submit again: round 2
    store.proposal.approval_round = 1;
    const again = await submitForApproval(deps, OWNER, "p1");
    expect(again.round).toBe(2);
  });
});
