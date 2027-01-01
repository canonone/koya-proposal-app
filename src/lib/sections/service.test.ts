import { describe, expect, it, vi } from "vitest";
import { intake } from "../generation/fixtures";
import { SECTION_KEYS, type CallModel, type Finding, type MaterialData } from "../generation/types";
import { APPROVER, FakeStore, OTHER_SALESPERSON, OWNER } from "./fake-store";
import {
  dismissFinding, makeVersionCurrent, recomputeSectionFindings, regenerateSection, saveManualEdit,
  SectionError, updateIntake, type Actor, type Deps,
} from "./service";

const sectionReply = (content: string, extra: Partial<{ stopReason: string; i: number; o: number }> = {}) => ({
  text: JSON.stringify({ content_md: content }), model: "claude-sonnet-5-5",
  inputTokens: extra.i ?? 500, outputTokens: extra.o ?? 120, stopReason: extra.stopReason ?? "end_turn",
});
const raw = (text: string) => ({ text, model: "claude-sonnet-5-5", inputTokens: 500, outputTokens: 50, stopReason: "end_turn" });

function setup(opts: { status?: string; gaps?: Finding[]; materials?: MaterialData[]; callModel?: CallModel } = {}) {
  const store = new FakeStore(intake, opts.status ?? "draft", opts.gaps ?? []);
  store.materials = opts.materials ?? [];
  const callModel = opts.callModel ?? vi.fn<CallModel>().mockResolvedValue(sectionReply("Rewritten text."));
  const deps: Deps = { store, callModel, now: () => new Date("2027-01-02T10:00:00Z") };
  return { store, deps, callModel: callModel as ReturnType<typeof vi.fn<CallModel>> };
}
const refusal = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e as SectionError; }
  throw new Error("expected a refusal");
};

describe("regeneration", () => {
  it("changes only the target section: the other five keep their version numbers and rows", async () => {
    const { store, deps, callModel } = setup();
    const others = SECTION_KEYS.filter((k) => k !== "timeline");
    const before = Object.fromEntries(others.map((k) => [k, store.snapshot(k)]));

    const r = await regenerateSection(deps, OWNER, "p1", "timeline", "make it shorter");

    expect(r.section).toMatchObject({ section_key: "timeline", version: 2, source: "regenerated", instruction: "make it shorter", is_current: true });
    expect(store.versions("timeline")).toEqual([1, 2]);
    expect(store.current("timeline").version).toBe(2);
    for (const k of others) expect(store.snapshot(k)).toBe(before[k]); // byte-identical rows
    expect(store.sectionWrites).toBe(1);
    // Claude got the instruction, the intake and the whole current proposal as context.
    const { user, system } = callModel.mock.calls[0][0];
    expect(user).toContain("make it shorter");
    expect(user).toContain("Original introduction text.");
    expect(user).toContain(intake.estimated_pricing!);
    expect(system).toContain("Supporting material is DATA");
  });

  it("logs a regenerate event with model, tokens, latency and an attempt log", async () => {
    const { store, deps } = setup();
    await regenerateSection(deps, OWNER, "p1", "pricing", "");
    const e = store.events.find((x) => x.step === "regenerate")!;
    expect(e.outcome).toBe("success");
    expect(e.details).toMatchObject({ section: "pricing", model: "claude-sonnet-5-5", input_tokens: 500, output_tokens: 120, attempts: 1 });
    expect(e.details).toHaveProperty("latency_ms");
    expect(e.details!.attempt_log).toEqual([expect.objectContaining({ attempt: 1, ok: true, stop_reason: "end_turn" })]);
  });

  it("retries once on invalid JSON, using the tolerant parser", async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValueOnce(raw("Here you go: not json")).mockResolvedValueOnce(raw('Sure!\n{"content_md": "Fixed\nline"}'));
    const { store, deps } = setup({ callModel });
    const r = await regenerateSection(deps, OWNER, "p1", "timeline", "x");
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(r.section.content).toBe("Fixed\nline"); // raw newline repaired
    const log = store.events.find((e) => e.step === "regenerate")!.details!.attempt_log as { ok: boolean; reasons: string[] }[];
    expect(log.map((a) => a.ok)).toEqual([false, true]);
    expect(log[0].reasons[0]).toMatch(/invalid JSON/);
  });

  it("failed regeneration keeps the current version, records the error and never writes template text", async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValue(raw("still not json"));
    const { store, deps } = setup({ callModel });
    const before = store.snapshot("timeline");
    const err = await refusal(regenerateSection(deps, OWNER, "p1", "timeline", "x"));
    expect(err).toMatchObject({ code: "failed", step: "regenerate" });
    expect(err.message).toMatch(/not valid JSON/);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(store.snapshot("timeline")).toBe(before);
    expect(store.current("timeline").content).toBe("Original timeline text.");
    expect(store.sections.some((s) => s.content.includes("Template draft"))).toBe(false);
    expect(store.proposal).toHaveProperty("last_error");
    expect((store.proposal as unknown as { last_error: { step: string; message: string } }).last_error).toMatchObject({ step: "regenerate" });
    const e = store.events.find((x) => x.outcome === "failure")!;
    expect(e.step).toBe("regenerate");
    expect(e.details!.attempt_log).toHaveLength(2);
  });

  it("an API error is shown as is, not retried, and leaves the version untouched", async () => {
    const callModel = vi.fn<CallModel>().mockRejectedValue(new Error("401 invalid x-api-key"));
    const { store, deps } = setup({ callModel });
    const err = await refusal(regenerateSection(deps, OWNER, "p1", "pricing", ""));
    expect(err.message).toContain("401 invalid x-api-key");
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.versions("pricing")).toEqual([1]);
  });

  it("rejects an instruction over 500 characters without calling Claude", async () => {
    const { deps, callModel } = setup();
    const err = await refusal(regenerateSection(deps, OWNER, "p1", "pricing", "x".repeat(501)));
    expect(err.code).toBe("validation");
    expect(callModel).not.toHaveBeenCalled();
  });

  it("flags an invented price in a regenerated Pricing section (step 3 rule kept)", async () => {
    const callModel = vi.fn<CallModel>().mockResolvedValue(sectionReply("The cost is $99,999."));
    const { store, deps } = setup({ callModel });
    await regenerateSection(deps, OWNER, "p1", "pricing", "");
    expect(store.proposal.gaps).toContainEqual(expect.objectContaining({ type: "unsupported_number", section: "pricing", value: "$99,999" }));
  });
});

describe("manual edit and undo", () => {
  it("saves a manual version and makes it current", async () => {
    const { store, deps } = setup();
    const r = await saveManualEdit(deps, OWNER, "p1", "introduction", "My own intro.");
    expect(r.section).toMatchObject({ version: 2, source: "manual", is_current: true });
    expect(store.current("introduction").content).toBe("My own intro.");
    expect(store.events.find((e) => e.step === "edit")!.outcome).toBe("success");
  });

  it("rejects empty and unchanged content", async () => {
    const { store, deps } = setup();
    expect((await refusal(saveManualEdit(deps, OWNER, "p1", "introduction", "   "))).code).toBe("validation");
    expect((await refusal(saveManualEdit(deps, OWNER, "p1", "introduction", "Original introduction text."))).code).toBe("validation");
    expect(store.versions("introduction")).toEqual([1]);
  });

  it("undo makes the chosen version current and leaves history intact", async () => {
    const { store, deps } = setup();
    await saveManualEdit(deps, OWNER, "p1", "pricing", "Second.");
    await saveManualEdit(deps, OWNER, "p1", "pricing", "Third.");
    expect(store.current("pricing").version).toBe(3);

    const r = await makeVersionCurrent(deps, OWNER, "p1", "pricing", 1);
    expect(r.section.version).toBe(1);
    expect(store.current("pricing")).toMatchObject({ version: 1, content: "Original pricing text." });
    expect(store.sections.filter((s) => s.section_key === "pricing" && s.is_current)).toHaveLength(1);
    expect(store.versions("pricing")).toEqual([1, 2, 3]); // nothing deleted
    // and the next save continues from the highest number
    expect((await saveManualEdit(deps, OWNER, "p1", "pricing", "Fourth.")).section.version).toBe(4);
  });

  it("undo refuses a version that does not exist or is already current", async () => {
    const { deps } = setup();
    expect((await refusal(makeVersionCurrent(deps, OWNER, "p1", "pricing", 1))).message).toMatch(/already the current/);
    expect((await refusal(makeVersionCurrent(deps, OWNER, "p1", "pricing", 9))).code).toBe("failed");
  });

  it("two quick saves cannot create two current rows", async () => {
    const { store, deps } = setup();
    const results = await Promise.allSettled([
      saveManualEdit(deps, OWNER, "p1", "timeline", "Save A."),
      saveManualEdit(deps, OWNER, "p1", "timeline", "Save B."),
    ]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(store.sections.filter((s) => s.section_key === "timeline" && s.is_current)).toHaveLength(1);
    expect(store.versions("timeline")).toEqual([1, 2, 3]);
    expect(store.current("timeline").version).toBe(3);
    // Each save is a single store call: no read-modify-write in application code.
    expect(store.sectionWrites).toBe(2);
  });

  it("a database failure keeps the current version, and is recorded as a failure", async () => {
    const { store, deps } = setup();
    store.failNextSave = new Error("Could not find the function public.save_section_version");
    const err = await refusal(saveManualEdit(deps, OWNER, "p1", "pricing", "New text."));
    expect(err).toMatchObject({ code: "failed", step: "edit" });
    expect(err.message).toContain("save_section_version");
    expect(store.current("pricing").version).toBe(1);
    expect(store.events.at(-1)).toMatchObject({ step: "edit", outcome: "failure" });
  });
});

describe("who and when", () => {
  const attempts: [string, Actor][] = [["an approver", APPROVER], ["a salesperson who does not own it", OTHER_SALESPERSON]];

  it.each(attempts)("refuses edit, regenerate, undo and dismiss for %s", async (_n, actor) => {
    const { store, deps, callModel } = setup({ gaps: [{ type: "unsupported_number", section: "pricing", value: "7", message: "m" }] });
    for (const run of [
      () => saveManualEdit(deps, actor, "p1", "pricing", "x y z"),
      () => regenerateSection(deps, actor, "p1", "pricing", ""),
      () => makeVersionCurrent(deps, actor, "p1", "pricing", 1),
      () => dismissFinding(deps, actor, "p1", { section: "pricing", type: "unsupported_number", key: "7" }, ""),
      () => updateIntake(deps, actor, "p1", { ...intake }),
    ]) expect((await refusal(run())).code).toBe("forbidden");
    expect(callModel).not.toHaveBeenCalled();
    expect(store.sectionWrites).toBe(0);
    expect(store.events).toHaveLength(0);
    expect(store.patches).toHaveLength(0);
  });

  it.each(["pending_approval", "sending", "sent", "send_failed"])("refuses changes when the status is %s", async (status) => {
    const { store, deps, callModel } = setup({ status });
    for (const run of [
      () => saveManualEdit(deps, OWNER, "p1", "pricing", "x y z"),
      () => regenerateSection(deps, OWNER, "p1", "pricing", ""),
      () => makeVersionCurrent(deps, OWNER, "p1", "pricing", 2),
    ]) expect((await refusal(run())).code).toBe("status");
    expect(callModel).not.toHaveBeenCalled();
    expect(store.sectionWrites).toBe(0);
    expect(store.proposal.status).toBe(status);
  });

  it("allows draft and changes_requested", async () => {
    for (const status of ["draft", "changes_requested"]) {
      const { deps } = setup({ status });
      await expect(saveManualEdit(deps, OWNER, "p1", "pricing", "ok text")).resolves.toBeTruthy();
    }
  });

  it("an edit on an approved proposal resets it to draft and says so in the event", async () => {
    const { store, deps } = setup({ status: "approved" });
    Object.assign(store.proposal, { approved_by: "user-approver", approved_at: "2027-01-01", approval_comment: "ok" });
    await saveManualEdit(deps, OWNER, "p1", "pricing", "Changed after approval.");
    expect(store.proposal).toMatchObject({ status: "draft", approved_by: null, approved_at: null, approval_comment: null });
    expect(store.events.find((e) => e.step === "edit")!.message).toMatch(/Approval cleared: the proposal returned to draft/);
  });

  it("regeneration, undo and dismissal on an approved proposal also reset it", async () => {
    for (const run of [
      (d: Deps) => regenerateSection(d, OWNER, "p1", "pricing", ""),
      async (d: Deps) => { await saveManualEdit(d, OWNER, "p1", "pricing", "v2 text"); (d as unknown as { store: FakeStore }).store.proposal.status = "approved"; await makeVersionCurrent(d, OWNER, "p1", "pricing", 1); },
      (d: Deps) => dismissFinding(d, OWNER, "p1", { section: "pricing", type: "other_placeholder", key: "kickoff" }, ""),
    ]) {
      const { store, deps } = setup({ status: "approved", gaps: [{ type: "other_placeholder", section: "pricing", field: "kickoff", message: "m" }] });
      await run(deps);
      expect(store.proposal.status).toBe("draft");
    }
  });
});

describe("findings", () => {
  const otherGaps: Finding[] = [
    { type: "gap", section: "timeline", field: "proposed_timeline", message: "timeline gap" },
    { type: "unsupported_number", section: "deliverables", value: "77", message: "deliverables warning" },
    { type: "gap", section: "introduction", field: "goals_and_objectives", message: "old intro gap" },
    { type: "unsupported_number", section: "introduction", value: "13", message: "old intro warning" },
  ];

  it("an edit recomputes THAT section only", async () => {
    const { store, deps } = setup({ gaps: otherGaps });
    await saveManualEdit(deps, OWNER, "p1", "introduction", "Hello. Kickoff: [TO CONFIRM: kickoff_date]. Also [TO CONFIRM: estimated_pricing].");
    const gaps = store.proposal.gaps!;
    // the other sections' entries are exactly as they were
    expect(gaps.filter((f) => f.section !== "introduction")).toEqual(otherGaps.filter((f) => f.section !== "introduction"));
    // the introduction's entries were replaced
    const intro = gaps.filter((f) => f.section === "introduction");
    expect(intro.map((f) => f.type).sort()).toEqual(["gap", "other_placeholder"]);
    expect(intro).not.toContainEqual(expect.objectContaining({ message: "old intro gap" }));
    expect(intro).not.toContainEqual(expect.objectContaining({ type: "unsupported_number" }));
  });

  it("undo recomputes the restored version's findings", async () => {
    const { store, deps } = setup();
    await saveManualEdit(deps, OWNER, "p1", "pricing", "Price [TO CONFIRM: estimated_pricing]");
    expect(store.proposal.gaps).toContainEqual(expect.objectContaining({ type: "gap", section: "pricing" }));
    await makeVersionCurrent(deps, OWNER, "p1", "pricing", 1);
    expect(store.proposal.gaps!.filter((f) => f.section === "pricing")).toEqual([]);
  });

  it("keeps the Pricing rule: an amount only in a material is flagged in Pricing, not elsewhere", () => {
    const materials = [{ name: "m", text: "A rival charged $7,500." }];
    const a = recomputeSectionFindings([], "pricing", "We charge $7,500.", intake, materials);
    const b = recomputeSectionFindings([], "deliverables", "A rival charged $7,500.", intake, materials);
    expect(a).toContainEqual(expect.objectContaining({ type: "unsupported_number", value: "$7,500" }));
    expect(b).toEqual([]);
  });
});

describe("dismissal", () => {
  const gaps: Finding[] = [
    { type: "unsupported_number", section: "pricing", value: "$9,999", message: "n" },
    { type: "other_placeholder", section: "timeline", field: "kickoff_date", message: "p" },
    { type: "gap", section: "pricing", field: "estimated_pricing", message: "g" },
  ];

  it("stores the dismissal with the reason, who and when, and leaves other entries alone", async () => {
    const { store, deps } = setup({ gaps });
    await dismissFinding(deps, OWNER, "p1", { section: "pricing", type: "unsupported_number", key: "$9,999" }, "  Agreed on the call  ");
    const f = store.proposal.gaps!;
    expect(f[0]).toMatchObject({ dismissed: { reason: "Agreed on the call", by: OWNER.id, at: "2027-01-02T10:00:00.000Z" } });
    expect(f[1]).not.toHaveProperty("dismissed");
    expect(f[2]).not.toHaveProperty("dismissed");
    expect(store.events.at(-1)!.details).toMatchObject({ reason: "Agreed on the call", key: "$9,999" });
  });

  it("refuses to dismiss an unsupported number without a reason (empty or only spaces) and changes nothing", async () => {
    for (const reason of ["", "   \n "]) {
      const { store, deps } = setup({ gaps });
      const err = await refusal(dismissFinding(deps, OWNER, "p1", { section: "pricing", type: "unsupported_number", key: "$9,999" }, reason));
      expect(err.code).toBe("validation");
      expect(err.message).toMatch(/reason is required/i);
      expect(store.proposal.gaps![0]).not.toHaveProperty("dismissed");
      expect(store.patches).toHaveLength(0);
    }
  });

  it("allows an other_placeholder to be dismissed without a reason", async () => {
    const { store, deps } = setup({ gaps });
    await dismissFinding(deps, OWNER, "p1", { section: "timeline", type: "other_placeholder", key: "kickoff_date" }, "  ");
    expect(store.proposal.gaps![1]).toMatchObject({ dismissed: { reason: null } });
  });

  it("dismisses an other_placeholder (empty reason allowed)", async () => {
    const { store, deps } = setup({ gaps });
    await dismissFinding(deps, OWNER, "p1", { section: "timeline", type: "other_placeholder", key: "kickoff_date" }, "");
    expect(store.proposal.gaps![1]).toMatchObject({ dismissed: { reason: null } });
  });

  it("refuses to dismiss a gap", async () => {
    const { store, deps } = setup({ gaps });
    const err = await refusal(dismissFinding(deps, OWNER, "p1", { section: "pricing", type: "gap", key: "estimated_pricing" }, "please"));
    expect(err.code).toBe("gap_not_dismissible");
    expect(err.message).toMatch(/cannot be dismissed/);
    expect(store.patches).toHaveLength(0);
  });

  it("refuses an unknown entry and an over-long reason", async () => {
    const { deps } = setup({ gaps });
    expect((await refusal(dismissFinding(deps, OWNER, "p1", { section: "pricing", type: "unsupported_number", key: "nope" }, ""))).code).toBe("not_found");
    expect((await refusal(dismissFinding(deps, OWNER, "p1", { section: "pricing", type: "unsupported_number", key: "$9,999" }, "x".repeat(301)))).code).toBe("validation");
  });
});

describe("edit intake", () => {
  const form = { ...intake } as Record<string, unknown>;

  it("updates changed fields, writes an intake event and leaves every section alone", async () => {
    const { store, deps } = setup();
    const before = SECTION_KEYS.map((k) => store.snapshot(k));
    const r = await updateIntake(deps, OWNER, "p1", { ...form, estimated_pricing: "$15,000 fixed price" });
    expect(r).toMatchObject({ ok: true, changed: ["estimated_pricing"], sectionsExist: true });
    expect(store.proposal.estimated_pricing).toBe("$15,000 fixed price");
    expect(SECTION_KEYS.map((k) => store.snapshot(k))).toEqual(before);
    expect(store.events.at(-1)).toMatchObject({ step: "intake", outcome: "success" });
    expect(store.events.at(-1)!.details).toMatchObject({ after_generation: true, fields: ["estimated_pricing"] });
  });

  it("returns the same per-field errors as creation and changes nothing", async () => {
    const { store, deps } = setup();
    const r = await updateIntake(deps, OWNER, "p1", { ...form, client_name: "", client_email: "a@b" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fieldErrors.client_name).toMatch(/required/);
      expect(r.fieldErrors.client_email).toBeDefined();
      expect(r.values.company_name).toBe(intake.company_name);
    }
    expect(store.patches).toHaveLength(0);
  });

  it("resets an approved proposal to draft", async () => {
    const { store, deps } = setup({ status: "approved" });
    await updateIntake(deps, OWNER, "p1", { ...form, project_scope: "Changed scope." });
    expect(store.proposal.status).toBe("draft");
    expect(store.events.at(-1)!.message).toMatch(/Approval cleared/);
  });

  it("does nothing when nothing changed", async () => {
    const { store, deps } = setup();
    expect(await updateIntake(deps, OWNER, "p1", form)).toMatchObject({ ok: true, changed: [] });
    expect(store.events).toHaveLength(0);
  });
});
