import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorInfo, attemptTimeoutMs, callWithTimeout, mayRetryApiError, claudeTimeoutMs, ClaudeTimeoutError, DEFAULT_TIMEOUT_MS, mayRetry } from "./budget";
import { generateProposal } from "./generate";
import { intake, reply, replyJson } from "./fixtures";
import { FALLBACK_LABEL } from "./template";
import type { CallModel } from "./types";
import { FakeStore, OWNER } from "../sections/fake-store";
import { regenerateSection, SectionError } from "../sections/service";

const SEC = 1000;
const never = () => new Promise<never>(() => {});
/** A model call that answers after `ms` of (fake) time. */
const after = (ms: number, text: string): CallModel => () => new Promise((resolve) => setTimeout(() => resolve(reply(text)), ms));
const sectionReply = (c: string) => JSON.stringify({ content_md: c });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Runs `fn` to completion under fake timers and reports how much fake time it took. */
async function timed<T>(fn: () => Promise<T>) {
  const t0 = Date.now();
  let at = 0;
  const settled = fn().then((v) => { at = Date.now(); return { v }; }, (e) => { at = Date.now(); return { e }; });
  await vi.advanceTimersByTimeAsync(120 * SEC);
  const r = await settled;
  return { ...r, elapsed: at - t0 }; // when it SETTLED, not when the clock stopped
}

describe("time budget helpers", () => {
  it("CLAUDE_TIMEOUT_MS defaults to 25 s, ignores bad values and never exceeds the 50 s budget", () => {
    expect(claudeTimeoutMs(undefined)).toBe(DEFAULT_TIMEOUT_MS);
    expect(claudeTimeoutMs("")).toBe(25_000);
    expect(claudeTimeoutMs("abc")).toBe(25_000);
    expect(claudeTimeoutMs("-5")).toBe(25_000);
    expect(claudeTimeoutMs("10000")).toBe(10_000);
    expect(claudeTimeoutMs("900000")).toBe(50_000);
    expect(claudeTimeoutMs("10")).toBe(1_000);
  });
  it("a retry only gets what is left of the 50 s budget", () => {
    expect(attemptTimeoutMs(25_000, 0)).toBe(25_000);
    expect(attemptTimeoutMs(25_000, 20_000)).toBe(25_000);
    expect(attemptTimeoutMs(40_000, 19_000)).toBe(31_000);
  });
  it("retry rule: not after a timeout, not after an attempt over 20 s", () => {
    expect(mayRetry(19_999, false)).toBe(true);
    expect(mayRetry(20_000, false)).toBe(true);
    expect(mayRetry(20_001, false)).toBe(false);
    expect(mayRetry(1_000, true)).toBe(false);
  });
  it("callWithTimeout rejects with a timeout error and aborts the call, even if the call ignores the signal", async () => {
    let signal: AbortSignal | undefined;
    const call: CallModel = (a) => { signal = a.signal; return never(); };
    const r = await timed(() => callWithTimeout(call, { system: "s", user: "u" }, 5 * SEC));
    expect((r as { e: unknown }).e).toBeInstanceOf(ClaudeTimeoutError);
    expect((r as { e: Error }).e.message).toBe("Claude did not answer within 5 seconds");
    expect(signal?.aborted).toBe(true);
    expect(r.elapsed).toBe(5 * SEC);
  });
});

describe("generation time budget (Claude mocked, fake timers)", () => {
  it("a timeout is not retried: the template fallback is used, with 'timeout' recorded", async () => {
    const callModel = vi.fn<CallModel>(never);
    const r = await timed(() => generateProposal({ intake, materials: [], callModel }));
    const res = (r as { v: Awaited<ReturnType<typeof generateProposal>> }).v;

    expect(callModel).toHaveBeenCalledTimes(1);
    expect(res.usedFallback).toBe(true);
    expect(res.timedOut).toBe(true);
    expect(res.attempts).toBe(1);
    expect(res.failureReason).toBe("timeout: Claude did not answer within 25 seconds");
    expect(res.attemptLog).toEqual([expect.objectContaining({ ok: false, timedOut: true, reasons: ["timeout", "Claude did not answer within 25 seconds"] })]);
    expect(res.sections.every((s) => s.content.startsWith(FALLBACK_LABEL))).toBe(true);
    expect(r.elapsed).toBe(25 * SEC);
  });

  it("an invalid reply after 21 s (over 20 s) is not retried", async () => {
    const callModel = vi.fn<CallModel>(after(21 * SEC, "not json at all"));
    const r = await timed(() => generateProposal({ intake, materials: [], callModel }));
    const res = (r as { v: Awaited<ReturnType<typeof generateProposal>> }).v;
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(res.usedFallback).toBe(true);
    expect(res.timedOut).toBe(false);
    expect(res.failureReason).toMatch(/slow attempt \(21 s, over 20 s\): not retried/);
    expect(res.attemptLog[0].reasons.join(" ")).toMatch(/not retried/);
    expect(r.elapsed).toBe(21 * SEC);
  });

  it("an invalid reply after 19 s IS retried, and a valid second reply is accepted", async () => {
    const callModel = vi.fn<CallModel>()
      .mockImplementationOnce(after(19 * SEC, "not json"))
      .mockImplementationOnce(after(10 * SEC, replyJson()));
    const r = await timed(() => generateProposal({ intake, materials: [], callModel }));
    const res = (r as { v: Awaited<ReturnType<typeof generateProposal>> }).v;
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(res.usedFallback).toBe(false);
    expect(r.elapsed).toBe(29 * SEC);
  });

  it("worst case: a 19 s invalid attempt then a retry that times out stays inside the budget (about 44 s)", async () => {
    const callModel = vi.fn<CallModel>().mockImplementationOnce(after(19 * SEC, "not json")).mockImplementationOnce(never);
    const r = await timed(() => generateProposal({ intake, materials: [], callModel }));
    const res = (r as { v: Awaited<ReturnType<typeof generateProposal>> }).v;
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(res.usedFallback).toBe(true);
    expect(res.timedOut).toBe(true);
    expect(res.attemptLog.map((a) => a.timedOut ?? false)).toEqual([false, true]);
    expect(r.elapsed).toBe(44 * SEC);
    expect(r.elapsed).toBeLessThanOrEqual(55 * SEC);
  });

  it("even a large CLAUDE_TIMEOUT_MS cannot push the retry past the 50 s Claude budget", async () => {
    const callModel = vi.fn<CallModel>().mockImplementationOnce(after(19 * SEC, "not json")).mockImplementationOnce(never);
    const r = await timed(() => generateProposal({ intake, materials: [], callModel, timeoutMs: 40 * SEC }));
    expect(r.elapsed).toBe(50 * SEC); // 19 s + (50 - 19) s
    expect(r.elapsed).toBeLessThanOrEqual(55 * SEC);
  });

  it("the timeout comes from CLAUDE_TIMEOUT_MS when it is set", async () => {
    vi.stubEnv("CLAUDE_TIMEOUT_MS", "8000");
    const r = await timed(() => generateProposal({ intake, materials: [], callModel: vi.fn<CallModel>(never) }));
    expect(r.elapsed).toBe(8 * SEC);
    expect((r as { v: { failureReason: string } }).v.failureReason).toBe("timeout: Claude did not answer within 8 seconds");
    vi.unstubAllEnvs();
  });
});

describe("regeneration time budget (Claude mocked, fake timers)", () => {
  const setup = (callModel: CallModel) => {
    const store = new FakeStore(intake);
    return { store, deps: { store, callModel: vi.fn<CallModel>(callModel), now: () => new Date("2027-01-02T10:00:00Z") } };
  };

  it("a timeout reports the error, leaves the section unchanged, records 'timeout' and sets last_error", async () => {
    const { store, deps } = setup(never);
    const before = store.snapshot("timeline");
    const r = await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", "shorter"));
    const e = (r as { e: SectionError }).e;

    expect(e).toBeInstanceOf(SectionError);
    expect(e.code).toBe("failed");
    expect(e.message).toMatch(/^timeout: Claude did not answer within 25 seconds/);
    expect(deps.callModel).toHaveBeenCalledTimes(1); // not retried
    expect(store.snapshot("timeline")).toBe(before); // unchanged
    expect(store.versions("timeline")).toEqual([1]);
    const ev = store.events.filter((x) => x.step === "regenerate" && x.outcome === "failure");
    expect(ev).toHaveLength(1);
    expect(ev[0].details).toMatchObject({ timed_out: true, attempts: 1, attempt_log: [{ timed_out: true, reasons: ["timeout", "Claude did not answer within 25 seconds"] }] });
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "regenerate" });
    expect(r.elapsed).toBe(25 * SEC);
  });

  it("an invalid reply after 21 s is not retried and the section is unchanged", async () => {
    const { store, deps } = setup(after(21 * SEC, "not json"));
    const r = await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""));
    expect((r as { e: SectionError }).e.message).toMatch(/slow attempt \(21 s, over 20 s\): not retried/);
    expect(deps.callModel).toHaveBeenCalledTimes(1);
    expect(store.versions("timeline")).toEqual([1]);
  });

  it("an invalid reply after 15 s is retried once; a good second reply is saved", async () => {
    const { store, deps } = setup(after(0, ""));
    deps.callModel
      .mockImplementationOnce(after(15 * SEC, "not json"))
      .mockImplementationOnce(after(5 * SEC, sectionReply("Rewritten text.")));
    const r = await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""));
    expect((r as { v: { section: { version: number } } }).v.section.version).toBe(2);
    expect(deps.callModel).toHaveBeenCalledTimes(2);
    expect(r.elapsed).toBe(20 * SEC);
    expect(store.versions("timeline")).toEqual([1, 2]);
  });

  it("worst case for regeneration also stays inside the budget", async () => {
    const { deps } = setup(never);
    deps.callModel.mockImplementationOnce(after(19 * SEC, "not json")).mockImplementationOnce(never);
    const r = await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""));
    expect(r.elapsed).toBe(44 * SEC);
    expect(r.elapsed).toBeLessThanOrEqual(55 * SEC);
  });
});

// ---------------------------------------------------------------- quick retry of API failures
const apiError = (status: number, message = "Overloaded") => Object.assign(new Error(message), { status });
const connError = () => Object.assign(new Error("Connection error."), { name: "APIConnectionError" });
const failAfter = (ms: number, err: Error): CallModel => () => new Promise((_, reject) => setTimeout(() => reject(err), ms));

describe("quick retry rule", () => {
  it("retryable: 429, 500, 502, 503, 529 and connection errors; never 400 or 401 or 404", () => {
    for (const st of [429, 500, 502, 503, 529]) expect(apiErrorInfo(apiError(st))).toEqual({ status: st, retryable: true });
    for (const st of [400, 401, 403, 404]) expect(apiErrorInfo(apiError(st)).retryable).toBe(false);
    expect(apiErrorInfo(connError())).toEqual({ status: null, retryable: true });
    expect(apiErrorInfo(Object.assign(new Error("x"), { code: "ECONNRESET" })).retryable).toBe(true);
    expect(apiErrorInfo(new Error("something else")).retryable).toBe(false);
  });
  it("needs a fast failure (under 10 s) and at least 25 s of the 50 s budget left", () => {
    const info = apiErrorInfo(apiError(529));
    expect(mayRetryApiError(info, 9_999, 9_999)).toBe(true);
    expect(mayRetryApiError(info, 10_000, 10_000)).toBe(false);
    expect(mayRetryApiError(info, 5_000, 25_000)).toBe(true); // exactly 25 s left
    expect(mayRetryApiError(info, 5_000, 25_001)).toBe(false);
    expect(mayRetryApiError(apiErrorInfo(apiError(401)), 100, 100)).toBe(false);
  });
});

describe("generation: quick API failures (Claude mocked)", () => {
  const gen = (callModel: CallModel) => timed(() => generateProposal({ intake, materials: [], callModel: vi.fn<CallModel>(callModel) }));
  type R = Awaited<ReturnType<typeof generateProposal>>;

  it("a 529 then success passes on attempt 2, with the status recorded", async () => {
    const callModel = vi.fn<CallModel>().mockImplementationOnce(failAfter(2 * SEC, apiError(529))).mockImplementationOnce(after(5 * SEC, replyJson()));
    const r = await timed(() => generateProposal({ intake, materials: [], callModel }));
    const res = (r as { v: R }).v;
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(res.usedFallback).toBe(false);
    expect(res.attempts).toBe(2);
    expect(res.attemptLog[0]).toMatchObject({ ok: false, errorStatus: 529 });
    expect(res.attemptLog[0].reasons.join(" ")).toMatch(/HTTP 529/);
    expect(res.attemptLog[1].ok).toBe(true);
    expect(r.elapsed).toBe(7 * SEC);
  });

  it("a connection error is retried once too", async () => {
    const callModel = vi.fn<CallModel>().mockImplementationOnce(failAfter(1 * SEC, connError())).mockImplementationOnce(after(1 * SEC, replyJson()));
    const res = ((await timed(() => generateProposal({ intake, materials: [], callModel }))) as { v: R }).v;
    expect(res.attempts).toBe(2);
    expect(res.usedFallback).toBe(false);
    expect(res.attemptLog[0].errorStatus).toBeNull();
  });

  it("a 529 twice falls back to the template, after exactly two attempts", async () => {
    const callModel = vi.fn<CallModel>().mockImplementation(failAfter(2 * SEC, apiError(529)));
    const res = ((await timed(() => generateProposal({ intake, materials: [], callModel }))) as { v: R }).v;
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(res.usedFallback).toBe(true);
    expect(res.attempts).toBe(2);
    expect(res.failureReason).toMatch(/Claude request failed: Overloaded \(HTTP 529\)/);
    expect(res.attemptLog.map((a) => a.errorStatus)).toEqual([529, 529]);
    expect(res.sections.every((s) => s.content.startsWith(FALLBACK_LABEL))).toBe(true);
  });

  it("a 401 (bad key) is never retried and goes straight to the fallback", async () => {
    const callModel = vi.fn<CallModel>().mockImplementation(failAfter(500, apiError(401, "invalid x-api-key")));
    const res = ((await timed(() => generateProposal({ intake, materials: [], callModel }))) as { v: R }).v;
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(res.usedFallback).toBe(true);
    expect(res.attempts).toBe(1);
    expect(res.attemptLog[0]).toMatchObject({ errorStatus: 401 });
  });

  it("a slow failure (10 s or more) is not retried", async () => {
    const callModel = vi.fn<CallModel>().mockImplementation(failAfter(10 * SEC, apiError(529)));
    const res = ((await gen(callModel)) as { v: R }).v;
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(res.usedFallback).toBe(true);
  });
});

describe("regeneration: quick API failures (Claude mocked)", () => {
  const setup = () => {
    const store = new FakeStore(intake);
    const callModel = vi.fn<CallModel>();
    return { store, callModel, deps: { store, callModel, now: () => new Date("2027-01-02T10:00:00Z") } };
  };

  it("a 529 then success saves a new version", async () => {
    const { store, callModel, deps } = setup();
    callModel.mockImplementationOnce(failAfter(2 * SEC, apiError(529))).mockImplementationOnce(after(3 * SEC, sectionReply("Rewritten text.")));
    const r = await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""));
    expect((r as { v: { section: { version: number } } }).v.section.version).toBe(2);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(store.versions("timeline")).toEqual([1, 2]);
  });

  it("a 529 twice reports the error and leaves the section unchanged, with the status in the attempt_log", async () => {
    const { store, callModel, deps } = setup();
    callModel.mockImplementation(failAfter(2 * SEC, apiError(529)));
    const before = store.snapshot("timeline");
    const e = ((await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""))) as { e: SectionError }).e;
    expect(e.message).toMatch(/Claude request failed: Overloaded \(HTTP 529\)/);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(store.snapshot("timeline")).toBe(before);
    const ev = store.events.filter((x) => x.step === "regenerate" && x.outcome === "failure")[0];
    expect(ev.details).toMatchObject({ attempts: 2, attempt_log: [{ error_status: 529 }, { error_status: 529 }] });
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "regenerate" });
  });

  it("a 401 is never retried", async () => {
    const { store, callModel, deps } = setup();
    callModel.mockImplementation(failAfter(500, apiError(401, "invalid x-api-key")));
    const e = ((await timed(() => regenerateSection(deps, OWNER, "p1", "timeline", ""))) as { e: SectionError }).e;
    expect(e.message).toMatch(/HTTP 401/);
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.versions("timeline")).toEqual([1]);
  });
});
