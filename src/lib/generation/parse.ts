import { ModelReplySchema, type ModelReply } from "./types";

export type ParseResult =
  | { ok: true; value: ModelReply }
  | { ok: false; error: string; reasons: string[] };

/** Parses Claude's reply: strips code fences, parses JSON, validates the shape. */
export function parseModelReply(text: string): ParseResult {
  let body = text.trim();
  const fenced = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```\s*$/.exec(body);
  if (fenced) body = fenced[1].trim();

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // Tolerate stray text around a single JSON object.
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    let recovered = false;
    if (start !== -1 && end > start) {
      try {
        json = JSON.parse(body.slice(start, end + 1));
        recovered = true;
      } catch {
        /* fall through to the reason below */
      }
    }
    if (!recovered) {
      const hint = body.startsWith("```")
        ? "code fence not stripped (fence is unterminated or the JSON inside is broken)"
        : !body.startsWith("{")
          ? "reply does not start with a JSON object (prose or nothing before it)"
          : "malformed or incomplete JSON";
      return { ok: false, error: "reply is not valid JSON", reasons: [`invalid JSON: ${hint}`] };
    }
  }

  const parsed = ModelReplySchema.safeParse(json);
  if (parsed.success) return { ok: true, value: parsed.data };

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
