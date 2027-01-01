import { ModelReplySchema, SectionReplySchema, type ModelReply, type ParseDiagnostics } from "./types";

export type ParseResult =
  | { ok: true; value: ModelReply; /** true when raw control characters had to be repaired */ repaired: boolean }
  | { ok: false; error: string; reasons: string[]; diagnostics?: ParseDiagnostics };

const SNIPPET = 150;

/** Escapes raw control characters (literal newlines, tabs, ...) that sit inside JSON string values. */
export function escapeControlCharsInStrings(json: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of json) {
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (escaped) { escaped = false; out += ch; continue; }
    if (ch === "\\") { escaped = true; out += ch; continue; }
    if (ch === '"') { inString = false; out += ch; continue; }
    if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch < " ") out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return out;
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

function positionOf(message: string): number | null {
  const m = /position (\d+)/.exec(message);
  return m ? Number(m[1]) : null;
}

type Tolerant =
  | { ok: true; value: unknown; repaired: boolean }
  | { ok: false; error: string; reasons: string[]; diagnostics: ParseDiagnostics };

/**
 * Parses Claude's reply as JSON, tolerantly, before anything is declared a failure:
 *   1. strip code fences (also when prose surrounds them);
 *   2. if that is not valid JSON, take the text from the first "{" to the last "}";
 *   3. if that still fails, escape raw control characters inside string values and parse once more.
 * Valid JSON parses exactly as before. Shared by full generation and section regeneration.
 */
export function parseJsonTolerant(text: string): Tolerant {
  let body = text.trim();
  const fenced = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```\s*$/.exec(body);
  if (fenced) body = fenced[1].trim();

  const direct = tryParse(body);
  if (direct.ok) return { ok: true, value: direct.value, repaired: false };

  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  const slice = start !== -1 && end > start ? body.slice(start, end + 1) : body;

  const sliced = slice === body ? direct : tryParse(slice);
  if (sliced.ok) return { ok: true, value: sliced.value, repaired: false };

  const fixed = tryParse(escapeControlCharsInStrings(slice));
  if (fixed.ok) return { ok: true, value: fixed.value, repaired: true };

  const hint = body.startsWith("```")
    ? "code fence not stripped (fence is unterminated or the JSON inside is broken)"
    : !body.includes("{")
      ? "reply contains no JSON object"
      : "malformed or incomplete JSON";
  return {
    ok: false,
    error: "reply is not valid JSON",
    reasons: [`invalid JSON: ${hint}`],
    diagnostics: {
      parseError: sliced.message,
      position: positionOf(sliced.message),
      repairError: fixed.message,
      head: text.slice(0, SNIPPET),
      tail: text.slice(-SNIPPET),
      chars: text.length,
    },
  };
}

export type SectionParseResult =
  | { ok: true; content: string; repaired: boolean }
  | { ok: false; error: string; reasons: string[]; diagnostics?: ParseDiagnostics };

/** Parses the reply to a single-section regeneration: {"content_md": "..."} */
export function parseSectionReply(text: string): SectionParseResult {
  const t = parseJsonTolerant(text);
  if (!t.ok) return t;
  const parsed = SectionReplySchema.safeParse(t.value);
  if (!parsed.success) {
    const reason = parsed.error.issues.some((i) => i.code === "too_small")
      ? "empty content_md"
      : "missing content_md (a string)";
    return { ok: false, error: `reply has the wrong shape (${reason})`, reasons: [reason] };
  }
  return { ok: true, content: parsed.data.content_md, repaired: t.repaired };
}

/** Parses Claude's full-proposal reply: tolerant JSON, then zod validation of the six sections. */
export function parseModelReply(text: string): ParseResult {
  const t = parseJsonTolerant(text);
  if (!t.ok) return t;
  const json = t.value;
  const repaired = t.repaired;

  const parsed = ModelReplySchema.safeParse(json);
  if (parsed.success) return { ok: true, value: parsed.data, repaired };

  const sectionsIn = (json as { sections?: { key?: unknown }[] } | null)?.sections;
  const reasons = new Set<string>();
  for (const issue of parsed.error.issues) {
    const idx = issue.path[0] === "sections" && typeof issue.path[1] === "number" ? issue.path[1] : null;
    const key = idx !== null ? String(sectionsIn?.[idx]?.key ?? `#${idx}`) : null;
    const last = issue.path[issue.path.length - 1];
    if (issue.message.startsWith("missing section")) reasons.add(issue.message);
    else if (last === "content_md" && key) {
      reasons.add(issue.code === "too_small" ? `empty content in section "${key}"` : `missing content_md in section "${key}"`);
    } else if (last === "key") reasons.add(`unknown or missing section key at position ${idx}`);
    else reasons.add(`${issue.path.join(".") || "reply"}: ${issue.message}`);
  }
  const list = [...reasons].slice(0, 6);
  return { ok: false, error: `reply has the wrong shape (${list.join("; ")})`, reasons: list };
}
