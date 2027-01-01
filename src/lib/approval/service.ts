// Submit for approval, approve, request changes (step 5).
// Pure logic: the database is injected (see sections/store.ts), so tests run with a fake.
// Every function re-checks role and status on the server. Approve and reject use ONE atomic
// conditional update (where status = 'pending_approval'), so only one request can win.

import { buildSourceText, checkNumbers, scanPlaceholders } from "../generation/checks";
import { clearLastError } from "../last-error";
import { SECTION_KEYS, SECTION_TITLES, type Finding, type MaterialData } from "../generation/types";
import type { Actor, EventInput, ProposalRow, SectionRow } from "../sections/service";
import { notifyManagers, type NotifyDeps } from "./notify";

export type ApprovalStep = "submit" | "approve" | "reject";

export interface ApprovalStore {
  getProposal(id: string): Promise<ProposalRow | null>;
  getCurrentSections(proposalId: string): Promise<SectionRow[]>;
  getMaterials(proposalId: string): Promise<MaterialData[]>;
  /**
   * One conditional update: apply `patch` only if the proposal's status is one of `from`.
   * Returns the updated row, or null when the status did not match (somebody else acted first).
   */
  transition(id: string, from: string[], patch: Record<string, unknown>): Promise<ProposalRow | null>;
  updateProposal(id: string, patch: Record<string, unknown>): Promise<void>;
  /** Returns an error message when the log write fails, otherwise null. Never throws. */
  logEvent(e: EventInput): Promise<string | null>;
}

export type ApprovalDeps = {
  store: ApprovalStore; now?: () => Date;
  /** When set, managers are emailed after a successful submit (best effort, never fails the submit). */
  notify?: NotifyDeps;
  /** Runs the notification later (for example Next's after()). Without it the notification is awaited inline. */
  schedule?: (fn: () => Promise<void>) => void;
};

export type ApprovalErrorCode = "forbidden" | "status" | "validation" | "not_found" | "blocked" | "conflict" | "failed";

/** A refusal or failure with a message that is safe to show to the user. */
export class ApprovalError extends Error {
  constructor(public code: ApprovalErrorCode, message: string, public step: ApprovalStep) {
    super(message);
    this.name = "ApprovalError";
  }
}

export const MAX_COMMENT = 1000;
export const SUBMITTABLE = ["draft", "changes_requested"];
export const ALREADY_HANDLED = "This proposal was already handled.";

export type Blocker = { section: string; title: string; kind: "gap" | "unsupported_number"; text: string };
export type Versions = Record<string, number>;
export type ActionResult = { warnings: string[] };

const titleOf = (key: string) => (SECTION_TITLES as Record<string, string>)[key] ?? key;

/**
 * What stops a submit. Open 'gap' entries ([TO CONFIRM: intake field]) always block, and
 * undismissed 'unsupported_number' entries block. A dismissed number counts as resolved
 * (the reason is optional, as in step 4). 'other_placeholder' entries never block.
 * The stored gaps are combined with a fresh scan of the current text, so a stale list cannot
 * let a placeholder through.
 */
export function findBlockers(sections: SectionRow[], stored: Finding[]): Blocker[] {
  const out: Blocker[] = [];
  const seen = new Set<string>();
  const add = (b: Blocker) => {
    const id = `${b.kind}|${b.section}|${b.text}`;
    if (!seen.has(id)) { seen.add(id); out.push(b); }
  };
  const fresh = sections.flatMap((s) => scanPlaceholders(s.section_key, s.content));
  for (const f of [...stored, ...fresh]) {
    if (f.type === "gap") {
      add({ section: f.section, title: titleOf(f.section), kind: "gap", text: `open gap [TO CONFIRM: ${f.field}]` });
    } else if (f.type === "unsupported_number" && !f.dismissed) {
      add({ section: f.section, title: titleOf(f.section), kind: "unsupported_number",
        text: `unsupported number "${f.value}". ${f.message} Edit the text, or dismiss it with a reason.` });
    }
  }
  const order = (k: string) => SECTION_KEYS.indexOf(k as (typeof SECTION_KEYS)[number]);
  return out.sort((a, b) => order(a.section) - order(b.section));
}

export function blockedMessage(blockers: Blocker[]): string {
  return `Cannot submit yet. ${blockers.length} item${blockers.length === 1 ? " is" : "s are"} blocking:\n` +
    blockers.map((b) => `- ${b.title}: ${b.text}`).join("\n");
}

const keyOf = (f: Finding) => `${f.section}|${f.type}|${f.type === "unsupported_number" ? f.value : f.field}`;

export type Recheck = { findings: Finding[]; newFindings: Finding[]; removed: number; keptDismissals: number };

/**
 * Re-runs the placeholder scan and the number check on ALL six sections against the CURRENT
 * intake and materials. A dismissal (with its reason) is kept only when the same finding (same
 * section, type and value) is still present; otherwise it is dropped with the finding.
 */
export function recheckAllSections(
  sections: SectionRow[], intake: ProposalRow, materials: MaterialData[], stored: Finding[],
): Recheck {
  const source = buildSourceText(intake, materials);
  const oldByKey = new Map(stored.map((f) => [keyOf(f), f]));
  const findings: Finding[] = [];
  for (const key of SECTION_KEYS) {
    const s = sections.find((x) => x.section_key === key);
    if (!s) continue;
    for (const f of [...scanPlaceholders(key, s.content), ...checkNumbers(key, s.content, source, { estimatedPricing: intake.estimated_pricing })]) {
      const old = oldByKey.get(keyOf(f));
      findings.push(f.type !== "gap" && old && old.type !== "gap" && old.dismissed ? { ...f, dismissed: old.dismissed } : f);
    }
  }
  const newKeys = new Set(findings.map(keyOf));
  const newFindings = findings.filter((f) => !oldByKey.has(keyOf(f)));
  return {
    findings, newFindings,
    removed: stored.filter((f) => !newKeys.has(keyOf(f))).length,
    keptDismissals: findings.filter((f) => f.type !== "gap" && f.dismissed).length,
  };
}

function versionsOf(sections: SectionRow[]): Versions {
  return Object.fromEntries(SECTION_KEYS.map((k) => [k, sections.find((s) => s.section_key === k)?.version ?? 0]));
}

// ----------------------------------------------------------------- failures
type Fail = { code: ApprovalErrorCode; message: string; details?: Record<string, unknown>; setLastError?: boolean };

/**
 * Records a failure or refusal and throws. The failure event always carries the step and the real
 * message. last_error is set only when the proposal itself needs attention (a blocked submit or a
 * real failure), not for a refused role or a lost race, because the proposal is not in error then.
 */
async function fail(deps: ApprovalDeps, actor: Actor, proposalId: string, step: ApprovalStep, f: Fail): Promise<never> {
  if (f.code !== "not_found") {
    if (f.setLastError) {
      try {
        await deps.store.updateProposal(proposalId, {
          last_error: { step, message: f.message, at: (deps.now?.() ?? new Date()).toISOString() },
        });
      } catch (e) {
        console.error(`[${step}] could not save last_error for ${proposalId}: ${e instanceof Error ? e.message : e}`);
      }
    }
    await deps.store.logEvent({
      proposalId, step, outcome: "failure", message: f.message, actorId: actor.id,
      details: { code: f.code, ...(f.details ?? {}) },
    });
  }
  throw new ApprovalError(f.code, f.message, step);
}

/** Wraps unexpected errors (database, network) as a recorded 'failed' error. */
async function guarded<T>(deps: ApprovalDeps, actor: Actor, proposalId: string, step: ApprovalStep, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApprovalError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${step}] ${proposalId}: ${message}`);
    return fail(deps, actor, proposalId, step, { code: "failed", message, setLastError: true });
  }
}

async function load(deps: ApprovalDeps, proposalId: string, step: ApprovalStep): Promise<ProposalRow> {
  const p = await deps.store.getProposal(proposalId);
  if (!p) throw new ApprovalError("not_found", "Proposal not found.", step);
  return p;
}

// ------------------------------------------------------------------- submit
export async function submitForApproval(deps: ApprovalDeps, actor: Actor, proposalId: string): Promise<ActionResult & { round: number; versions: Versions }> {
  const step = "submit";
  return guarded(deps, actor, proposalId, step, async () => {
    const p = await load(deps, proposalId, step);
    if (actor.role !== "salesperson" || p.created_by !== actor.id) {
      await fail(deps, actor, proposalId, step, { code: "forbidden", message: "Only the salesperson who owns this proposal can submit it for approval." });
    }
    if (!SUBMITTABLE.includes(p.status)) {
      await fail(deps, actor, proposalId, step, {
        code: "status",
        message: p.status === "pending_approval"
          ? "This proposal is already waiting for approval."
          : `This proposal is "${p.status.replace(/_/g, " ")}" and cannot be submitted. Only a draft or a proposal with changes requested can be submitted.`,
      });
    }

    const sections = await deps.store.getCurrentSections(proposalId);
    const missing = SECTION_KEYS.filter((k) => !sections.some((s) => s.section_key === k));
    if (missing.length > 0) {
      await fail(deps, actor, proposalId, step, {
        code: "blocked", setLastError: true, details: { missing },
        message: `Cannot submit yet. These sections have no text: ${missing.map(titleOf).join(", ")}. Generate the proposal first.`,
      });
    }
    // Re-check everything against the current intake and materials before looking at blockers,
    // so text that went stale after an intake change cannot slip through.
    const materials = await deps.store.getMaterials(proposalId);
    const recheck = recheckAllSections(sections, p, materials, p.gaps ?? []);
    await deps.store.updateProposal(proposalId, { gaps: recheck.findings });
    const recheckDetails = {
      new_findings: recheck.newFindings.length, removed_findings: recheck.removed,
      kept_dismissals: recheck.keptDismissals,
      new: recheck.newFindings.map((f) => ({ section: f.section, type: f.type, key: f.type === "unsupported_number" ? f.value : f.field })),
    };

    const blockers = findBlockers(sections, recheck.findings);
    if (blockers.length > 0) {
      const note = recheck.newFindings.length > 0
        ? `Re-checked against the current intake: ${recheck.newFindings.length} new finding${recheck.newFindings.length === 1 ? "" : "s"}.\n`
        : "";
      await fail(deps, actor, proposalId, step, {
        code: "blocked", setLastError: true, message: note + blockedMessage(blockers), details: { blockers, recheck: recheckDetails },
      });
    }

    const round = (p.approval_round ?? 0) + 1;
    const versions = versionsOf(sections);
    const updated = await deps.store.transition(proposalId, SUBMITTABLE, {
      status: "pending_approval", approval_round: round,
      approved_by: null, approved_at: null, approval_comment: null, ...clearLastError(p.last_error, "submit"),
    });
    if (!updated) {
      return fail(deps, actor, proposalId, step, { code: "conflict", message: "This proposal was already submitted or changed by someone else. Reload the page." });
    }
    const logErr = await deps.store.logEvent({
      proposalId, step, outcome: "success", actorId: actor.id,
      message: `Submitted for approval (round ${round})`,
      details: {
        round, versions, by_email: actor.email ?? null,
        dismissed: recheck.keptDismissals, recheck: recheckDetails,
      },
    });
    if (deps.notify) {
      const notify = deps.notify;
      const run = () => notifyManagers(notify, (e) => deps.store.logEvent(e), actor.id, updated, round);
      try {
        if (deps.schedule) deps.schedule(run); else await run();
      } catch (e) {
        // notifyManagers never throws; this only guards the scheduler. The submit has already succeeded.
        console.error(JSON.stringify({ level: "error", event: "notify_managers_schedule_failed", proposalId, message: e instanceof Error ? e.message : String(e) }));
      }
    }
    return { round, versions, warnings: logErr ? [logErr] : [] };
  });
}

// ------------------------------------------------------- approve / reject
type Decision = "approve" | "reject";

async function decide(deps: ApprovalDeps, actor: Actor, proposalId: string, kind: Decision, rawComment: string): Promise<ActionResult & { versions: Versions }> {
  const step: ApprovalStep = kind;
  return guarded(deps, actor, proposalId, step, async () => {
    const verb = kind === "approve" ? "approve" : "request changes on";
    if (actor.role !== "manager") {
      // Checked before loading, so a salesperson learns nothing about the proposal.
      await fail(deps, actor, proposalId, step, { code: "forbidden", message: `Only a manager can ${verb} a proposal.` });
    }
    const p = await load(deps, proposalId, step);
    if (p.created_by === actor.id) {
      await fail(deps, actor, proposalId, step, { code: "forbidden", message: `You created this proposal, so you cannot ${verb} it. Another manager must do it.` });
    }
    if (p.status !== "pending_approval") {
      await fail(deps, actor, proposalId, step, {
        code: "status",
        message: ["approved", "changes_requested"].includes(p.status) ? ALREADY_HANDLED
          : `This proposal is "${p.status.replace(/_/g, " ")}", not waiting for approval.`,
      });
    }
    const comment = rawComment.replace(/\r\n/g, "\n").trim();
    if (comment.length > MAX_COMMENT) {
      await fail(deps, actor, proposalId, step, { code: "validation", message: `The comment is too long (${comment.length} characters). The limit is ${MAX_COMMENT}.` });
    }
    if (kind === "reject" && !comment) {
      await fail(deps, actor, proposalId, step, { code: "validation", message: "A comment is required when requesting changes, so the salesperson knows what to fix." });
    }

    const versions = versionsOf(await deps.store.getCurrentSections(proposalId));
    const at = (deps.now?.() ?? new Date()).toISOString();
    const patch = kind === "approve"
      ? { status: "approved", approved_by: actor.id, approved_at: at, approval_comment: comment || null, ...clearLastError(p.last_error, kind) }
      : { status: "changes_requested", approved_by: null, approved_at: null, approval_comment: comment, ...clearLastError(p.last_error, kind) };
    // The only write that changes status: it succeeds for exactly one caller.
    const updated = await deps.store.transition(proposalId, ["pending_approval"], patch);
    if (!updated) {
      return fail(deps, actor, proposalId, step, { code: "conflict", message: ALREADY_HANDLED });
    }
    const logErr = await deps.store.logEvent({
      proposalId, step, outcome: "success", actorId: actor.id,
      message: kind === "approve" ? "Approved" : "Changes requested",
      details: { round: p.approval_round, versions, comment: comment || null, by_email: actor.email ?? null },
    });
    return { versions, warnings: logErr ? [logErr] : [] };
  });
}

export const approveProposal = (deps: ApprovalDeps, actor: Actor, proposalId: string, comment: string) =>
  decide(deps, actor, proposalId, "approve", comment);
export const requestChanges = (deps: ApprovalDeps, actor: Actor, proposalId: string, comment: string) =>
  decide(deps, actor, proposalId, "reject", comment);
