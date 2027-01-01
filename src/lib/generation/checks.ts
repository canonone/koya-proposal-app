import { INTAKE_FIELD_NAMES, type Finding, type GeneratedSection, type IntakeData } from "./types";

// ---------------------------------------------------------------- placeholders
const PLACEHOLDER_RE = /\[TO CONFIRM:\s*([^\]]*?)\s*\]/gi;

const INTAKE_NAMES = new Set<string>(INTAKE_FIELD_NAMES);

/**
 * Every [TO CONFIRM: name] in a section is recorded. A name that is one of the 11 intake fields
 * is a blocking 'gap'; any other name is a dismissible 'other_placeholder' that does not block.
 */
export function scanPlaceholders(section: string, content: string): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const m of content.matchAll(PLACEHOLDER_RE)) {
    const field = m[1] || "unspecified";
    if (seen.has(field)) continue;
    seen.add(field);
    if (INTAKE_NAMES.has(field.toLowerCase())) {
      out.push({ type: "gap", section, field: field.toLowerCase(), message: `Needs confirmation: ${field.replace(/_/g, " ")}` });
    } else {
      out.push({ type: "other_placeholder", section, field,
        message: `Placeholder "${field}" is not an intake field. Fill it in by hand or dismiss it; it does not block submission.` });
    }
  }
  return out;
}

// ------------------------------------------------------------- number check
// NOTE: only digit-based numbers, currency amounts and dates are checked. Number words
// (for example "six weeks" or "twelve months") are NOT checked.

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";

function monthIndex(name: string): number {
  const n = name.toLowerCase().replace(/\.$/, "");
  return MONTHS.findIndex((m) => m.startsWith(n.slice(0, 3)));
}
const pad = (n: number | string) => String(n).padStart(2, "0");

const DATE_PATTERNS: { re: RegExp; canon: (m: RegExpExecArray) => string }[] = [
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, canon: (m) => `${m[1]}-${m[2]}-${m[3]}` },
  { re: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, canon: (m) => `${m[3]}-${pad(m[1])}-${pad(m[2])}` },
  { re: new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"),
    canon: (m) => `${m[3]}-${pad(monthIndex(m[1]) + 1)}-${pad(m[2])}` },
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE},?\\s+(\\d{4})\\b`, "gi"),
    canon: (m) => `${m[3]}-${pad(monthIndex(m[2]) + 1)}-${pad(m[1])}` },
  { re: new RegExp(`\\b${MONTH_RE}\\s+(\\d{4})\\b`, "gi"),
    canon: (m) => `${m[2]}-${pad(monthIndex(m[1]) + 1)}` },
];

type Span = { start: number; end: number };

function findDates(text: string): { canon: string; raw: string; span: Span }[] {
  const found: { canon: string; raw: string; span: Span }[] = [];
  for (const { re, canon } of DATE_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const span = { start: m.index, end: m.index + m[0].length };
      if (found.some((f) => span.start < f.span.end && span.end > f.span.start)) continue; // overlaps a longer date
      found.push({ canon: canon(m), raw: m[0], span });
    }
  }
  return found;
}

const NUMBER_RE = /(?<![\w.])(?:[$€£]\s?)?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|%))?(?![\w])/gi;

// A currency amount: a symbol before the number, or a currency code/word after it.
const CURRENCY_RE = /(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn)\b)?|\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn)\b)?\s?(?:USD|EUR|GBP|NGN|dollars?|euros?|pounds?|naira)\b)/gi;

/** Canonical numeric value of a token like "$5,000", "5k", "15%", "1.5m". */
function numericValue(token: string): number | null {
  const m = /^(?:[$€£]\s?)?(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|bn|%))?$/i.exec(token.trim());
  if (!m) return null;
  let v = Number(m[1].replace(/,/g, ""));
  if (Number.isNaN(v)) return null;
  const suffix = (m[2] ?? "").toLowerCase();
  if (suffix === "k") v *= 1_000;
  else if (suffix === "m") v *= 1_000_000;
  else if (suffix === "bn") v *= 1_000_000_000;
  return Math.round(v * 1e6) / 1e6;
}

/** Removes markdown list markers and heading numbers, which are not content figures. */
function stripStructuralNumbers(md: string): string {
  return md
    .replace(PLACEHOLDER_RE, " ")
    .split("\n")
    .map((line) => line
      .replace(/^\s{0,6}#{1,6}\s*\d+[.)]?\s+/, "")   // "## 1. Introduction"
      .replace(/^\s{0,6}\d{1,3}[.)]\s+/, ""))         // "1. item" / "2) item"
    .join("\n");
}

function numbersOf(text: string): Set<number> {
  const set = new Set<number>();
  for (const m of text.matchAll(NUMBER_RE)) {
    const v = numericValue(m[0]);
    if (v !== null) set.add(v);
  }
  return set;
}

export function buildSourceText(intake: IntakeData, materials: { name: string; text: string }[]): string {
  return [...Object.values(intake), ...materials.map((m) => m.text)].filter(Boolean).join("\n");
}

/**
 * Flags numbers, currency amounts and dates in a section that appear in neither the intake
 * fields nor the supporting material. Commas, spaces, currency symbols, case and date
 * formats are normalised before comparing.
 */
export function checkNumbers(
  section: string,
  content: string,
  source: string,
  opts?: { estimatedPricing: string | null },
): Finding[] {
  const findings: Finding[] = [];
  const text = stripStructuralNumbers(content);

  const sourceDates = new Set(findDates(source).map((d) => d.canon));
  // Source also contributes every numeric token, including those inside its dates.
  const sourceNumbers = numbersOf(source);
  const srcLower = source.toLowerCase();

  const dates = findDates(text);
  const flagged = new Set<string>();
  for (const d of dates) {
    const monthYearOk = d.canon.length === 7 && [...sourceDates].some((s) => s.startsWith(d.canon));
    if (!sourceDates.has(d.canon) && !monthYearOk && !srcLower.includes(d.raw.toLowerCase()) && !flagged.has(d.raw)) {
      flagged.add(d.raw);
      findings.push({ type: "unsupported_number", section, value: d.raw,
        message: `The date "${d.raw}" does not appear in the intake or supporting material.` });
    }
  }

  // Numbers outside the dates already checked.
  let rest = text;
  for (const d of [...dates].sort((a, b) => b.span.start - a.span.start)) {
    rest = rest.slice(0, d.span.start) + " ".repeat(d.span.end - d.span.start) + rest.slice(d.span.end);
  }
  // Pricing section: a currency amount must match an amount in the estimated_pricing intake field.
  // Even an amount that appears in a supporting material is flagged, because material text is not
  // an authorised price source. (In every other section, numbers in materials count as supported.)
  if (section === "pricing" && opts) {
    const allowed = numbersOf(opts.estimatedPricing ?? "");
    const amounts = [...rest.matchAll(CURRENCY_RE)].reverse();
    for (const m of [...amounts].reverse()) {
      const raw = m[0].trim();
      const nm = /\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn)\b)?/i.exec(raw);
      const v = nm ? numericValue(nm[0]) : null;
      if (v === null || allowed.has(v) || flagged.has(raw)) continue;
      flagged.add(raw);
      findings.push({ type: "unsupported_number", section, value: raw,
        message: `The amount "${raw}" is not in the estimated pricing field. Pricing must come from the estimated pricing field.` });
    }
    for (const m of amounts) {
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index! + m[0].length);
    }
  }
  for (const m of rest.matchAll(NUMBER_RE)) {
    const raw = m[0].trim();
    const v = numericValue(raw);
    if (v === null || sourceNumbers.has(v) || flagged.has(raw)) continue;
    flagged.add(raw);
    findings.push({ type: "unsupported_number", section, value: raw,
      message: `The figure "${raw}" does not appear in the intake or supporting material.` });
  }
  return findings;
}

/** Placeholder scan plus number check over all sections. */
export function analyseSections(sections: GeneratedSection[], source: string, estimatedPricing: string | null): Finding[] {
  return sections.flatMap((s) => [
    ...scanPlaceholders(s.key, s.content),
    ...checkNumbers(s.key, s.content, source, { estimatedPricing }),
  ]);
}
