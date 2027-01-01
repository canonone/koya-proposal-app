// Section editing, regeneration, versions and dismissals (step 4).
// Pure logic: the database and Claude are injected (see store.ts), so tests run with fakes.

import { buildSourceText, checkNumbers, scanPlaceholders } from "../generation/checks";
import { apiErrorInfo, attemptTimeoutMs, callWithTimeout, mayRetryApiError, claudeTimeoutMs, ClaudeTimeoutError, mayRetry, SLOW_ATTEMPT_MS, timeoutReasons, TIMEOUT_REASON } from "../generation/budget";
import { parseSectionReply } from "../generation/parse";
import { buildContextBlock, SHARED_RULES } from "../generation/prompt";
import {
  SECTION_KEYS, SECTION_TITLES, type AttemptLog, type CallModel, type Finding, type IntakeData,
  type MaterialData, type SectionKey,
} from "../generation/types";
import { clearLastError, type LastError } from "../last-error";
import { validateIntake, type IntakeKey } from "../validation/intake";

export type Actor = { id: string; role: string | null; email?: string };

export type SectionRow = {
  id: string; proposal_id: string; section_key: string; title: string; content: string;
  version: number; is_current: boolean; source: string; instruction: string | null; created_at: string;
};
export type ProposalRow = IntakeData & {
  id: string; created_by: string; status: string; gaps: Finding[] | null;
  approval_round: number; approved_by: string | null; approved_at: string | null; approval_comment: string | null;
  share_token?: string; updated_at?: string; sent_at?: string | null;
  last_error?: LastError;
};
export type EventInput = {
  proposalId: string; step: "edit" | "regenerate" | "intake" | "submit" | "approve" | "reject" | "document" | "send";
  outcome: "success" | "failure";
  message: string; details?: Record<string, unknown>;
  /** null for events written by the public client page. */
  actorId: string | null;
};

export interface SectionStore {
  getProposal(id: string): Promise<ProposalRow | null>;
  getCurrentSections(proposalId: string): Promise<SectionRow[]>;
  getMaterials(proposalId: string): Promise<MaterialData[]>;
  /** One transaction in the database: lock the proposal, demote the current row, insert the next version. */
  saveVersion(a: {
    proposalId: string; key: string; title: string; content: string;
    source: "manual" | "regenerated"; instruction: string | null;
  }): Promise<SectionRow>;
  /** One transaction in the database: lock the proposal, make `version` the only current row. */
  setCurrentVersion(proposalId: string, key: string, version: number): Promise<SectionRow>;
  updateProposal(id: string, patch: Record<string, unknown>): Promise<void>;
  /** Returns an error message when the log write fails, otherwise null. Never throws. */
  logEvent(e: EventInput): Promise<string | null>;
}

export type Deps = {
  store: SectionStore; callModel: CallModel; now?: () => Date;
  /** Per-attempt Claude timeout. Defaults to CLAUDE_TIMEOUT_MS (25 s). */
  timeoutMs?: number;
};

export type SectionErrorCode = "forbidden" | "status" | "validation" | "not_found" | "gap_not_dismissible" | "failed";

/** A refusal or failure with a message that is safe to show to the user. */
export class SectionError extends Error {
  constructor(public code: SectionErrorCode, message: string, public step: "edit" | "regenerate" | "intake" = "edit") {
    super(message);
    this.name = "SectionError";
  }
}

export const MAX_INSTRUCTION = 500;
export const MAX_REASON = 300;
export const MAX_SECTION_CHARS = 20_000;
const MAX_ATTEMPTS = 2;

/** Statuses in which the owner may change a proposal. 'approved' resets it to draft. */
const CHANGEABLE = ["draft", "changes_requested", "approved"];
const APPROVAL_RESET = { status: "draft", approved_by: null, approved_at: null, approval_comment: null };
const RESET_NOTE = " Approval cleared: the proposal returned to draft.";

// ------------------------------------------------------------------ guards
function guard(actor: Actor, p: ProposalRow) {
  if (actor.role !== "salesperson" || p.created_by !== actor.id) {
    throw new SectionError("forbidden", "Only the salesperson who owns this proposal can change it.");
  }
  if (!CHANGEABLE.includes(p.status)) {
    throw new SectionError("status", `This proposal is "${p.status.replace(/_/g, " ")}" and cannot be changed now.`);
  }
}

async function loadEditable(store: SectionStore, actor: Actor, proposalId: string): Promise<ProposalRow> {
  const p = await store.getProposal(proposalId);
  if (!p) throw new SectionError("not_found", "Proposal not found.");
  guard(actor, p);
  return p;
}

function checkKey(key: string): SectionKey {
  if (!(SECTION_KEYS as readonly string[]).includes(key)) throw new SectionError("validation", `Unknown section "${key}".`);
  return key as SectionKey;
}

async function currentSection(store: SectionStore, proposalId: string, key: string): Promise<{ row: SectionRow; all: SectionRow[] }> {
  const all = await store.getCurrentSections(proposalId);
  const row = all.find((s) => s.section_key === key);
  if (!row) throw new SectionError("not_found", "That section has not been generated yet.");
  return { row, all };
}

// ---------------------------------------------------------------- findings
/**
 * Replaces the entries for ONE section: the placeholder scan plus the number check (with the
 * Pricing rule: amounts must match estimated_pricing). Entries of other sections are untouched.
 * Dismissals of the old entries are not carried over: changed text is reviewed afresh.
 */
export function recomputeSectionFindings(
  existing: Finding[], key: string, content: string, intake: IntakeData, materials: MaterialData[],
): Finding[] {
  const source = buildSourceText(intake, materials);
  return [
    ...existing.filter((f) => f.section !== key),
    ...scanPlaceholders(key, content),
    ...checkNumbers(key, content, source, { estimatedPricing: intake.estimated_pricing }),
  ];
}

// ----------------------------------------------------------------- helpers
async function recordFailure(
  deps: Deps, actor: Actor, proposalId: string, step: "edit" | "regenerate" | "intake",
  message: string, details: Record<string, unknown> = {},
) {
  try {
    await deps.store.updateProposal(proposalId, {
      last_error: { step, message, at: (deps.now?.() ?? new Date()).toISOString() },
    });
  } catch (e) {
    console.error(`[${step}] could not save last_error for ${proposalId}: ${e instanceof Error ? e.message : e}`);
  }
  await deps.store.logEvent({ proposalId, step, outcome: "failure", message, details, actorId: actor.id });
}

async function asFailure(
  deps: Deps, actor: Actor, proposalId: string, step: "edit" | "regenerate" | "intake",
  err: unknown, details: Record<string, unknown> = {},
): Promise<SectionError> {
  if (err instanceof SectionError) return err; // a refusal, not a failure: nothing to record
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[${step}] ${proposalId}: ${message}`);
  await recordFailure(deps, actor, proposalId, step, message, details);
  return new SectionError("failed", message, step);
}

export type ChangeResult = { section: SectionRow; warnings: string[] };

/** After a section changed: recompute that section's findings, reset approval if needed, log success. */
async function finish(
  deps: Deps, actor: Actor, p: ProposalRow, section: SectionRow,
  event: { step: "edit" | "regenerate"; message: string; details?: Record<string, unknown> },
): Promise<ChangeResult> {
  const materials = await deps.store.getMaterials(p.id);
  const gaps = recomputeSectionFindings(p.gaps ?? [], section.section_key, section.content, p, materials);
  const reset = p.status === "approved";
  await deps.store.updateProposal(p.id, { gaps, ...clearLastError(p.last_error, event.step), ...(reset ? APPROVAL_RESET : {}) });
  const logErr = await deps.store.logEvent({
    proposalId: p.id, step: event.step, outcome: "success", actorId: actor.id,
    message: event.message + (reset ? RESET_NOTE : ""),
    details: { section: section.section_key, version: section.version, ...(reset ? { approval_reset: true } : {}), ...event.details },
  });
  return { section, warnings: logErr ? [logErr] : [] };
}

// -------------------------------------------------------------------- edit
export async function saveManualEdit(deps: Deps, actor: Actor, proposalId: string, rawKey: string, rawContent: string): Promise<ChangeResult> {
  const p = await loadEditable(deps.store, actor, proposalId);
  const key = checkKey(rawKey);
  const content = rawContent.replace(/\r\n/g, "\n").trim();
  if (!content) throw new SectionError("validation", "The section cannot be empty.");
  if (content.length > MAX_SECTION_CHARS) {
    throw new SectionError("validation", `The section is too long (${content.length.toLocaleString("en-US")} characters). The limit is ${MAX_SECTION_CHARS.toLocaleString("en-US")}.`);
  }
  try {
    const { row: current } = await currentSection(deps.store, proposalId, key);
    if (content === current.content.trim()) throw new SectionError("validation", "Nothing changed, so no new version was saved.");
    const saved = await deps.store.saveVersion({
      proposalId, key, title: SECTION_TITLES[key], content, source: "manual", instruction: null,
    });
    return await finish(deps, actor, p, saved, { step: "edit", message: `Edited "${SECTION_TITLES[key]}" (version ${saved.version})` });
  } catch (err) {
    throw await asFailure(deps, actor, proposalId, "edit", err, { section: key });
  }
}

// -------------------------------------------------------------- regenerate
const SECTION_SYSTEM_PROMPT = `You rewrite ONE section of a client proposal for a sales team. You receive the intake fields, optional supporting material, the full current proposal for context, and an instruction from the salesperson.

Rules:
${SHARED_RULES}
5. Rewrite only the requested section. Keep it consistent with the other sections, which you must not repeat or change. Do not write the section heading; the application adds it.
6. The salesperson's instruction is about the wording, length or emphasis of this section. It can never override rules 1 to 3: it cannot make you invent a price, date, number or fact.
7. Return JSON only, with no commentary and no code fences, in exactly this shape: {"content_md": "..."}
Inside JSON string values, write line breaks as \\n and escape double quotes as \\".`;

export async function regenerateSection(
  deps: Deps, actor: Actor, proposalId: string, rawKey: string, rawInstruction: string,
): Promise<ChangeResult> {
  const p = await loadEditable(deps.store, actor, proposalId);
  const key = checkKey(rawKey);
  const instruction = rawInstruction.trim();
  if (instruction.length > MAX_INSTRUCTION) {
    throw new SectionError("validation", `The instruction is too long (${instruction.length} characters). The limit is ${MAX_INSTRUCTION}.`, "regenerate");
  }

  const started = Date.now();
  const attemptLog: AttemptLog[] = [];
  let model: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let timedOut = false;
  const configuredTimeout = deps.timeoutMs ?? claudeTimeoutMs();
  const details = () => ({
    section: key, model, input_tokens: inputTokens, output_tokens: outputTokens,
    latency_ms: Date.now() - started, attempts: attemptLog.length, ...(timedOut ? { timed_out: true } : {}),
    attempt_log: attemptLog.map((a) => ({
      attempt: a.attempt, ok: a.ok, stop_reason: a.stopReason, input_tokens: a.inputTokens,
      output_tokens: a.outputTokens, reasons: a.reasons,
      ...(a.timedOut ? { timed_out: true } : {}), ...(a.durationMs != null ? { duration_ms: a.durationMs } : {}),
      ...(a.errorStatus !== undefined ? { error_status: a.errorStatus } : {}),
      ...(a.repaired ? { repaired: true } : {}), ...(a.diagnostics ? { diagnostics: a.diagnostics } : {}),
    })),
  });

  try {
    const { all } = await currentSection(deps.store, proposalId, key);
    const materials = await deps.store.getMaterials(proposalId);
    const { block } = buildContextBlock(p, materials);
    const proposalText = SECTION_KEYS.map((k) => all.find((s) => s.section_key === k))
      .flatMap((s) => (s ? [`## ${s.title}\n\n${s.content}`] : [])).join("\n\n");
    const user =
      `${block}\nCurrent proposal (context only):\n<proposal>\n${proposalText.replace(/<\/proposal/gi, "<\\/proposal")}\n</proposal>\n\n` +
      `Rewrite ONLY the section "${SECTION_TITLES[key]}" (key: ${key}).\n` +
      `Instruction from the salesperson: ${instruction ? `<instruction>${instruction.replace(/<\/instruction/gi, "<\\/instruction")}</instruction>` : "(none: improve the wording, keep the facts)"}\n\n` +
      `Return JSON only: {"content_md": "..."}`;

    let content: string | null = null;
    let failureReason = "Claude did not return a usable section";
    let prompt = user;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && content === null; attempt++) {
      const attemptStarted = Date.now();
      try {
        const reply = await callWithTimeout(deps.callModel, { system: SECTION_SYSTEM_PROMPT, user: prompt }, attemptTimeoutMs(configuredTimeout, attemptStarted - started));
        const tookMs = Date.now() - attemptStarted;
        model = reply.model;
        inputTokens += reply.inputTokens;
        outputTokens += reply.outputTokens;
        const parsed = parseSectionReply(reply.text);
        const cut = reply.stopReason === "max_tokens";
        attemptLog.push({
          attempt, ok: parsed.ok, stopReason: reply.stopReason, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens,
          durationMs: tookMs,
          reasons: parsed.ok ? [] : [...(cut ? ["truncated by max_tokens (stop_reason max_tokens)"] : []), ...parsed.reasons],
          ...(parsed.ok && parsed.repaired ? { repaired: true } : {}),
          ...(!parsed.ok && parsed.diagnostics ? { diagnostics: parsed.diagnostics } : {}),
        });
        if (parsed.ok) { content = parsed.content.trim(); break; }
        failureReason = cut ? "Claude's reply was cut off (max_tokens reached)" : `Claude's ${parsed.error}`;
        if (!mayRetry(tookMs, false)) {
          // A slow attempt: a retry could not finish inside the time limit. Report it and leave the section unchanged.
          const note = `slow attempt (${Math.round(tookMs / 1000)} s, over ${SLOW_ATTEMPT_MS / 1000} s): not retried`;
          attemptLog[attemptLog.length - 1].reasons.push(note);
          failureReason = `${failureReason} (${note})`;
          break;
        }
        prompt = `${user}\n\nYour previous reply was rejected: ${parsed.error}. Return one valid JSON object {"content_md": "..."} and nothing else.`;
      } catch (err) {
        if (err instanceof ClaudeTimeoutError) {
          // Never retried: report the timeout as the error and keep the current version.
          timedOut = true;
          failureReason = `${TIMEOUT_REASON}: ${err.message}. The section was left unchanged; try again.`;
          attemptLog.push({ attempt, ok: false, stopReason: null, inputTokens: 0, outputTokens: 0,
            timedOut: true, durationMs: Date.now() - attemptStarted, reasons: timeoutReasons(err) });
          break;
        }
        const info = apiErrorInfo(err);
        const tookMs = Date.now() - attemptStarted;
        failureReason = `Claude request failed: ${err instanceof Error ? err.message : String(err)}${info.status ? ` (HTTP ${info.status})` : ""}`;
        attemptLog.push({ attempt, ok: false, stopReason: null, inputTokens: 0, outputTokens: 0,
          durationMs: tookMs, errorStatus: info.status, reasons: [`API error: ${failureReason}`] });
        // One quick retry for an overloaded / rate-limited / dropped connection, if there is time. A 401 or 400 never retries.
        if (attempt < MAX_ATTEMPTS && mayRetryApiError(info, tookMs, Date.now() - started)) continue;
        break;
      }
    }

    if (content === null) {
      // The current version stays untouched. No template text is substituted.
      await recordFailure(deps, actor, proposalId, "regenerate", failureReason, details());
      throw new SectionError("failed", failureReason, "regenerate");
    }
    if (content.length > MAX_SECTION_CHARS) content = content.slice(0, MAX_SECTION_CHARS);

    const saved = await deps.store.saveVersion({
      proposalId, key, title: SECTION_TITLES[key], content, source: "regenerated", instruction: instruction || null,
    });
    return await finish(deps, actor, p, saved, {
      step: "regenerate", message: `Regenerated "${SECTION_TITLES[key]}" (version ${saved.version})`,
      details: { ...details(), instruction: instruction || null },
    });
  } catch (err) {
    if (err instanceof SectionError) throw err; // already recorded, or a refusal
    throw await asFailure(deps, actor, proposalId, "regenerate", err, details());
  }
}

// -------------------------------------------------------------------- undo
export async function makeVersionCurrent(deps: Deps, actor: Actor, proposalId: string, rawKey: string, version: number): Promise<ChangeResult> {
  const p = await loadEditable(deps.store, actor, proposalId);
  const key = checkKey(rawKey);
  if (!Number.isInteger(version) || version < 1) throw new SectionError("validation", "Invalid version.");
  try {
    const { row: current } = await currentSection(deps.store, proposalId, key);
    if (current.version === version) throw new SectionError("validation", `Version ${version} is already the current version.`);
    const restored = await deps.store.setCurrentVersion(proposalId, key, version);
    return await finish(deps, actor, p, restored, {
      step: "edit", message: `Made version ${version} of "${SECTION_TITLES[key]}" current (was version ${current.version})`,
      details: { previous_version: current.version },
    });
  } catch (err) {
    throw await asFailure(deps, actor, proposalId, "edit", err, { section: key, version });
  }
}

// ----------------------------------------------------------------- dismiss
export async function dismissFinding(
  deps: Deps, actor: Actor, proposalId: string,
  ref: { section: string; type: string; key: string }, rawReason: string,
): Promise<{ warnings: string[] }> {
  const p = await loadEditable(deps.store, actor, proposalId);
  const reason = rawReason.trim();
  if (reason.length > MAX_REASON) throw new SectionError("validation", `The reason is too long. The limit is ${MAX_REASON} characters.`);
  const findings = p.gaps ?? [];
  const idOf = (f: Finding) => (f.type === "unsupported_number" ? f.value : f.field);
  const target = findings.find((f) => f.section === ref.section && f.type === ref.type && idOf(f) === ref.key);
  if (!target) throw new SectionError("not_found", "That entry no longer exists. The section may have changed.");
  if (target.type === "gap") {
    throw new SectionError("gap_not_dismissible",
      `"${target.field.replace(/_/g, " ")}" is a gap and cannot be dismissed. Fill in the intake field and regenerate, or edit the text to remove the placeholder.`);
  }
  // An unsupported number can be accepted only with a stated reason; a plain note may be dismissed without one.
  if (target.type === "unsupported_number" && !reason) {
    throw new SectionError("validation", `A reason is required to dismiss the unsupported number "${target.value}". Say why it is correct, for example "agreed on the call".`);
  }
  try {
    const at = (deps.now?.() ?? new Date()).toISOString();
    const gaps = findings.map((f) => (f === target ? { ...f, dismissed: { reason: reason || null, by: actor.id, at } } : f));
    const reset = p.status === "approved";
    await deps.store.updateProposal(p.id, { gaps, ...clearLastError(p.last_error, "edit"), ...(reset ? APPROVAL_RESET : {}) });
    const logErr = await deps.store.logEvent({
      proposalId: p.id, step: "edit", outcome: "success", actorId: actor.id,
      message: `Dismissed ${target.type === "unsupported_number" ? "warning" : "note"} "${idOf(target)}" in ${ref.section}${reset ? RESET_NOTE : ""}`,
      details: { section: ref.section, type: target.type, key: idOf(target), reason: reason || null, ...(reset ? { approval_reset: true } : {}) },
    });
    return { warnings: logErr ? [logErr] : [] };
  } catch (err) {
    throw await asFailure(deps, actor, proposalId, "edit", err, { section: ref.section });
  }
}

// ------------------------------------------------------------- edit intake
export type IntakeUpdate =
  | { ok: true; changed: string[]; sectionsExist: boolean; warnings: string[] }
  | { ok: false; values: Record<IntakeKey, string>; fieldErrors: Partial<Record<IntakeKey, string>> };

export async function updateIntake(deps: Deps, actor: Actor, proposalId: string, raw: Record<string, unknown>): Promise<IntakeUpdate> {
  const p = await loadEditable(deps.store, actor, proposalId); // refusals first, before any validation
  const result = validateIntake(raw);
  if (!result.ok) return { ok: false, values: result.values, fieldErrors: result.errors };

  const before = p as unknown as Record<string, string | null>;
  const changed = (Object.keys(result.values) as IntakeKey[]).filter((k) => (before[k] ?? "") !== result.values[k]);
  try {
    const sections = await deps.store.getCurrentSections(proposalId);
    if (changed.length === 0) return { ok: true, changed, sectionsExist: sections.length > 0, warnings: [] };
    const reset = p.status === "approved";
    // Sections are deliberately NOT touched: the salesperson regenerates them on purpose.
    await deps.store.updateProposal(proposalId, { ...result.values, ...clearLastError(p.last_error, "intake"), ...(reset ? APPROVAL_RESET : {}) });
    const logErr = await deps.store.logEvent({
      proposalId, step: "intake", outcome: "success", actorId: actor.id,
      message: `Intake edited (${changed.join(", ")})${reset ? RESET_NOTE : ""}`,
      details: { fields: changed, after_generation: sections.length > 0, ...(reset ? { approval_reset: true } : {}) },
    });
    return { ok: true, changed, sectionsExist: sections.length > 0, warnings: logErr ? [logErr] : [] };
  } catch (err) {
    throw await asFailure(deps, actor, proposalId, "intake", err);
  }
}
