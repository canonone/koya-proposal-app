import { z } from "zod";

export const SECTION_KEYS = [
  "introduction", "proposed_solution", "deliverables", "timeline", "pricing", "next_steps",
] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export const SECTION_TITLES: Record<SectionKey, string> = {
  introduction: "Introduction",
  proposed_solution: "Proposed Solution",
  deliverables: "Deliverables",
  timeline: "Timeline",
  pricing: "Pricing",
  next_steps: "Next Steps",
};

/** Shape of the JSON Claude must return (DESIGN.md section 5). */
export const ModelReplySchema = z.object({
  sections: z
    .array(z.object({
      key: z.enum(SECTION_KEYS),
      title: z.string().optional(),
      content_md: z.string().trim().min(1, "content_md is empty"),
    }))
    .superRefine((arr, ctx) => {
      const seen = new Set(arr.map((s) => s.key));
      for (const k of SECTION_KEYS) {
        if (!seen.has(k)) ctx.addIssue({ code: "custom", message: `missing section "${k}"` });
      }
      if (seen.size !== arr.length) ctx.addIssue({ code: "custom", message: "duplicate section key" });
    }),
  gaps: z.array(z.object({ field: z.string(), reason: z.string().optional() })).optional().default([]),
  materials_used: z.array(z.object({ section: z.string(), material: z.string() })).optional().default([]),
});
export type ModelReply = z.infer<typeof ModelReplySchema>;

/** Reply to a single-section regeneration. */
export const SectionReplySchema = z.object({ content_md: z.string().trim().min(1, "content_md is empty") });

export type IntakeData = {
  client_name: string | null; client_email: string | null; company_name: string | null;
  date_of_call: string | null; salesperson_name: string | null; client_needs_summary: string | null;
  project_scope: string | null; goals_and_objectives: string | null; recommended_services: string | null;
  proposed_timeline: string | null; estimated_pricing: string | null;
};
export type MaterialData = { name: string; text: string };

export type GeneratedSection = { key: SectionKey; title: string; content: string };

/** Stored in proposals.gaps. */
export const INTAKE_FIELD_NAMES = [
  "client_name", "client_email", "company_name", "date_of_call", "salesperson_name",
  "client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services",
  "proposed_timeline", "estimated_pricing",
] as const;

/**
 * gap: a [TO CONFIRM: <intake field>] placeholder. Blocks submission.
 * other_placeholder: a [TO CONFIRM: <anything else>] placeholder. Dismissible, does NOT block.
 * unsupported_number: a figure or date that is not in the intake or supporting material.
 */
export type Finding =
  | { type: "gap"; section: string; field: string; message: string }
  | { type: "other_placeholder"; section: string; field: string; message: string; dismissed?: Dismissal }
  | { type: "unsupported_number"; section: string; value: string; message: string; dismissed?: Dismissal };

/** A warning the salesperson has accepted. 'gap' entries can never be dismissed. */
export type Dismissal = { reason: string | null; by: string; at: string };

export type ModelCallResult = {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string | null;
};
/** A function that sends (system, user) to Claude. Injected so tests can mock it. */
export type CallModel = (args: {
  system: string; user: string;
  /** Aborted when the attempt times out (see budget.ts). */
  signal?: AbortSignal;
  /** The per-attempt timeout, so the real call can use the same limit. */
  timeoutMs?: number;
}) => Promise<ModelCallResult>;

/** Why a reply could not be parsed. Proposal text only, no secrets. */
export type ParseDiagnostics = {
  parseError: string;
  /** Character position from the JSON.parse error, when the engine reports one. */
  position: number | null;
  /** Error from the parse retry after repairing raw control characters (null if no repair was tried). */
  repairError: string | null;
  head: string;
  tail: string;
  chars: number;
};

export type AttemptLog = {
  attempt: number;
  ok: boolean;
  stopReason: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Why this attempt was rejected (empty when ok). */
  reasons: string[];
  /** Set when the reply needed its raw control characters repaired before it parsed. */
  repaired?: boolean;
  /** Set when the reply could not be parsed as JSON. */
  diagnostics?: ParseDiagnostics;
  /** Set when the attempt hit the time limit. `reasons` then starts with "timeout". */
  timedOut?: boolean;
  /** How long the attempt took. */
  durationMs?: number;
  /** HTTP status of an API failure (for example 529 or 401); null for a connection error. */
  errorStatus?: number | null;
};

export type GenerationResult = {
  sections: GeneratedSection[];
  findings: Finding[];
  materialsUsed: { section: string; material: string }[];
  usedFallback: boolean;
  failureReason: string | null;
  attempts: number;
  /** One entry per attempt. Token totals above are summed across attempts. */
  attemptLog: AttemptLog[];
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  materialsTruncated: boolean;
  /** True when an attempt timed out (the template fallback was used). */
  timedOut: boolean;
};
