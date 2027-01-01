import { describe, expect, it, vi } from "vitest";
import { escapeControlCharsInStrings, parseModelReply } from "./parse";
import { generateProposal } from "./generate";
import { intake, reply, replyJson } from "./fixtures";
import { SECTION_KEYS, type CallModel } from "./types";

const obj = (content: Record<string, string> = {}) => ({
  sections: SECTION_KEYS.map((key) => ({ key, title: key, content_md: content[key] ?? `Content for ${key}.` })),
  gaps: [],
  materials_used: [],
});
/** JSON.stringify, then turn each escaped \n inside strings into a RAW newline (what the model sometimes emits). */
const withRawNewlines = (o: unknown) => JSON.stringify(o).replace(/\\n/g, "\n");

describe("tolerant parsing", () => {
  it("parses valid JSON exactly as before (no repair)", () => {
    const r = parseModelReply(replyJson());
    expect(r.ok && r.repaired).toBe(false);
  });

  it("ignores prose before and after the JSON", () => {
    const r = parseModelReply(`Here is the proposal you asked for:\n\n${replyJson()}\n\nLet me know if you want changes.`);
    expect(r.ok).toBe(true);
  });

  it("handles a code fence surrounded by extra text", () => {
    const r = parseModelReply("Sure, here it is:\n```json\n" + replyJson() + "\n```\nHope that helps!");
    expect(r.ok).toBe(true);
  });

  it("repairs a raw newline inside a string value and keeps the text", () => {
    const r = parseModelReply(withRawNewlines(obj({ introduction: "Line one\nLine two" })));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.repaired).toBe(true);
      expect(r.value.sections[0].content_md).toBe("Line one\nLine two");
    }
  });

  it("repairs raw tabs, and leaves already-escaped sequences and structure alone", () => {
    expect(escapeControlCharsInStrings('{"a": "x\ty\\n\\"q\\""}\n')).toBe('{"a": "x\\ty\\n\\"q\\""}\n');
    const r = parseModelReply('{"sections": [],\n  "gaps": []}'); // newlines outside strings are fine
    expect(r.ok).toBe(false); // fails zod (no sections), not parsing
    if (!r.ok) expect(r.diagnostics).toBeUndefined();
  });

  it("still fails on genuinely broken JSON and records diagnostics", () => {
    const broken = '{"sections": [{"key": "introduction", "content_md": "He said "hello" to us"}]}';
    const r = parseModelReply(broken);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reasons[0]).toMatch(/invalid JSON/);
      expect(r.diagnostics).toMatchObject({ chars: broken.length, head: broken, tail: broken });
      expect(r.diagnostics!.parseError).toMatch(/JSON|token|position/i);
      expect(r.diagnostics!.position).toEqual(expect.any(Number));
      expect(r.diagnostics!.repairError).toEqual(expect.any(String));
    }
  });

  it("keeps only the first and last 150 characters in diagnostics", () => {
    const long = '{"sections": [' + "x".repeat(1000) + " broken";
    const r = parseModelReply(long);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.diagnostics!.head).toHaveLength(150);
      expect(r.diagnostics!.tail).toHaveLength(150);
      expect(r.diagnostics!.chars).toBe(long.length);
    }
  });

  it("sends repaired output through zod validation: a missing section is still rejected", () => {
    const o = obj({ introduction: "a\nb" });
    o.sections = o.sections.filter((s) => s.key !== "pricing");
    const r = parseModelReply(withRawNewlines(o));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons.join(" ")).toContain('missing section "pricing"');
  });
});

describe("repaired output goes through the checks (mocked Claude)", () => {
  const ok = (text: string) => reply(text);

  it("records gaps and unsupported numbers from a repaired reply, and logs it as repaired", async () => {
    const text = withRawNewlines(obj({ pricing: "Price: [TO CONFIRM: estimated_pricing]\nOr $9,999." }));
    const callModel = vi.fn<CallModel>().mockResolvedValue(ok(text));
    const r = await generateProposal({ intake, materials: [], callModel });
    expect(callModel).toHaveBeenCalledTimes(1); // no retry needed
    expect(r.usedFallback).toBe(false);
    expect(r.attemptLog[0]).toMatchObject({ ok: true, repaired: true });
    expect(r.findings).toContainEqual(expect.objectContaining({ type: "gap", section: "pricing", field: "estimated_pricing" }));
    expect(r.findings).toContainEqual(expect.objectContaining({ type: "unsupported_number", section: "pricing", value: "$9,999" }));
  });

  it("stores diagnostics on a failed attempt in the attempt log", async () => {
    const broken = '{"sections": [{"key": "introduction", "content_md": "He said "hi""}]}';
    const callModel = vi.fn<CallModel>().mockResolvedValueOnce(ok(broken)).mockResolvedValueOnce(ok(replyJson()));
    const r = await generateProposal({ intake, materials: [], callModel });
    expect(r.attemptLog[0].ok).toBe(false);
    expect(r.attemptLog[0].diagnostics).toMatchObject({ chars: broken.length, head: broken, tail: broken });
    expect(r.attemptLog[1].diagnostics).toBeUndefined();
  });
});
