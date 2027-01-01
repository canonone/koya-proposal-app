// Sending an approved proposal to the client (step 6).
// Pure logic: the database and the email provider are injected, so tests run with fakes.
//
// Double-send guard, in three layers:
//  1. ONE SQL statement (claim_proposal_send) claims the send (status approved/send_failed, or a 'sending' claim older than 5 minutes).
//  2. The idempotency key <proposal_id>-<approval_round> is sent to the provider and checked against earlier successes.
//  3. The database refuses a second successful send_attempts row per key (migration 0003).

import { buildClientEmail } from "../email/template";
import { linkCode } from "./link-code";
import { clearLastError } from "../last-error";
import type { SendEmail } from "../email/types";
import { SECTION_KEYS, SECTION_TITLES } from "../generation/types";
import type { Actor, EventInput, ProposalRow, SectionRow } from "../sections/service";

export type Versions = Record<string, number>;

export interface DeliveryStore {
  getProposal(id: string): Promise<ProposalRow | null>;
  getCurrentSections(proposalId: string): Promise<SectionRow[]>;
  /** The section versions recorded in the latest successful 'approve' event, or null if there is none. */
  getApprovedVersions(proposalId: string): Promise<Versions | null>;
  /**
   * The SQL function claim_proposal_send: ONE statement that sets status -> 'sending' where status is
   * 'approved' or 'send_failed', or 'sending' with updated_at older than 5 minutes. Returns the row, or null.
   */
  claim(id: string): Promise<ProposalRow | null>;
  updateProposal(id: string, patch: Record<string, unknown>): Promise<void>;
  hasSuccessfulAttempt(idempotencyKey: string): Promise<boolean>;
  /** The id of the newest successful send attempt (the access code is derived from it), or null. */
  getLatestSuccessAttemptId(proposalId: string): Promise<string | null>;
  insertAttempt(a: { proposalId: string; provider: string; to: string; subject: string; idempotencyKey: string }): Promise<string>;
  finishAttempt(id: string, r: { outcome: "success" | "failure"; providerMessageId?: string | null; error?: string | null }): Promise<void>;
  /** Returns an error message when the log write fails, otherwise null. Never throws. */
  logEvent(e: EventInput): Promise<string | null>;
}

export type DeliveryDeps = {
  store: DeliveryStore;
  sendEmail: SendEmail;
  /** Name of the configured provider (EMAIL_PROVIDER), recorded on the attempt before sending. */
  provider: string;
  /** APP_BASE_URL, used to build the client link. */
  baseUrl: string;
  /** LINK_CODE_SECRET. Undefined means the access-code feature is off: the email has no code. */
  linkSecret?: string;
  now?: () => Date;
};

export type DeliveryErrorCode = "forbidden" | "status" | "not_found" | "blocked" | "conflict" | "failed" | "config";

/** A refusal or failure with a message that is safe to show to the user. */
export class DeliveryError extends Error {
  constructor(public code: DeliveryErrorCode, message: string, public warnings: string[] = []) {
    super(message);
    this.name = "DeliveryError";
  }
  readonly step = "send";
}

export const STALE_MS = 5 * 60 * 1000;
export const IN_PROGRESS = "A send is already in progress or finished.";

const titleOf = (key: string) => (SECTION_TITLES as Record<string, string>)[key] ?? key;
const SENDABLE_SOON = ["approved", "send_failed", "sending"];

export type SendResult = { to: string; provider: string; messageId: string; link: string; warnings: string[] };

export async function sendToClient(deps: DeliveryDeps, actor: Actor, proposalId: string): Promise<SendResult> {
  const { store } = deps;
  const now = () => deps.now?.() ?? new Date();
  const warnings: string[] = [];
  const log = async (e: Omit<EventInput, "proposalId" | "actorId">) => {
    const err = await store.logEvent({ ...e, proposalId, actorId: actor.id });
    if (err) warnings.push(err); // never swallowed: the page shows it
  };

  /** Records a failure or refusal and throws. last_error is set only when the proposal needs attention. */
  async function refuse(code: DeliveryErrorCode, message: string, o: { setLastError?: boolean; details?: Record<string, unknown> } = {}): Promise<never> {
    if (o.setLastError) {
      try {
        await store.updateProposal(proposalId, { last_error: { step: "send", message, at: now().toISOString() } });
      } catch (e) {
        console.error(JSON.stringify({ level: "error", event: "last_error_write_failed", proposalId, message: e instanceof Error ? e.message : String(e) }));
      }
    }
    await log({ step: "send", outcome: "failure", message, details: { code, ...(o.details ?? {}) } });
    throw new DeliveryError(code, message, warnings);
  }

  let claimedByUs = false; // this call moved the proposal to 'sending'
  let emailStarted = false; // the provider was called, so the email may have gone out
  try {
    const p = await store.getProposal(proposalId);
    if (!p) throw new DeliveryError("not_found", "Proposal not found.");

    if (actor.role !== "salesperson" || p.created_by !== actor.id) {
      return await refuse("forbidden", "Only the salesperson who owns this proposal can send it to the client.");
    }
    if (!deps.baseUrl) return await refuse("config", "APP_BASE_URL is not set, so the client link cannot be built. Nothing was sent.");
    if (["draft", "pending_approval", "changes_requested"].includes(p.status)) {
      return await refuse("status", `This proposal is "${p.status.replace(/_/g, " ")}". It can be sent only after it has been approved.`);
    }
    if (!SENDABLE_SOON.includes(p.status)) return await refuse("conflict", IN_PROGRESS); // already sent

    // (a) Send-time check: exactly the versions that were approved.
    const approved = await store.getApprovedVersions(proposalId);
    if (!approved) {
      return await refuse("blocked", "There is no approval record for this proposal, so it cannot be sent. Submit it for approval again.", { setLastError: true });
    }
    const current = await store.getCurrentSections(proposalId);
    const mismatches = SECTION_KEYS.flatMap((k) => {
      const now_ = current.find((s) => s.section_key === k)?.version;
      return now_ === approved[k] ? [] : [`${titleOf(k)} (approved version ${approved[k] ?? "none"}, current ${now_ ?? "none"})`];
    });
    if (mismatches.length > 0) {
      return await refuse("blocked",
        `The proposal changed after it was approved, so it was not sent: ${mismatches.join("; ")}. Get the current text approved again.`,
        { setLastError: true, details: { mismatches } });
    }

    // (b) Claim the send with one conditional update.
    const claimed = await store.claim(proposalId);
    if (!claimed) return await refuse("conflict", IN_PROGRESS);
    claimedByUs = true;

    // From here the proposal is 'sending'. Every exit leaves it sent, send_failed, or (rarely) 'sending' to be reclaimed.
    const key = `${proposalId}-${p.approval_round}`;
    const link = `${deps.baseUrl.replace(/\/+$/, "")}/p/${p.share_token ?? ""}`;
    const to = p.client_email ?? "";
    const emailFields = { companyName: p.company_name ?? "", clientName: p.client_name ?? "", salespersonName: p.salesperson_name ?? "", link };
    // The subject does not depend on the access code, so it is known before the attempt row exists.
    const { subject } = buildClientEmail(emailFields);

    /** The email did NOT go out: release the claim as send_failed with the real error, and log it. */
    async function failSend(message: string, details: Record<string, unknown> = {}): Promise<never> {
      let saveNote = "";
      try {
        await store.updateProposal(proposalId, { status: "send_failed", last_error: { step: "send", message, at: now().toISOString() } });
      } catch (e) {
        saveNote = ` (The failed status could not be saved either: ${e instanceof Error ? e.message : String(e)}. The send can be retried after 5 minutes.)`;
      }
      await log({ step: "send", outcome: "failure", message: message + saveNote, details: { to, provider: deps.provider, idempotency_key: key, ...details } });
      throw new DeliveryError("failed", message + saveNote, warnings);
    }

    if (!p.share_token) return await failSend("This proposal has no share token, so the client link cannot be built.");
    if (!to) return await failSend("This proposal has no client email address.");

    // An earlier attempt for this key already succeeded (for example the status update was lost): do not send again.
    let already: boolean;
    try { already = await store.hasSuccessfulAttempt(key); } catch (e) {
      return await failSend(`Could not check earlier send attempts: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (already) {
      try {
        await store.updateProposal(proposalId, { status: "sent", sent_at: now().toISOString(), ...clearLastError(p.last_error, "send") });
      } catch (e) {
        return await failSend(`An earlier attempt already sent this email, but the status could not be saved: ${e instanceof Error ? e.message : String(e)}`);
      }
      await log({ step: "send", outcome: "success", message: `Already sent by an earlier attempt (key ${key}); no second email was sent`, details: { to, idempotency_key: key } });
      return { to, provider: deps.provider, messageId: "", link, warnings };
    }

    // (c) Record the attempt as pending BEFORE sending, so a crash leaves a trace.
    let attemptId: string;
    try {
      attemptId = await store.insertAttempt({ proposalId, provider: deps.provider, to, subject, idempotencyKey: key });
    } catch (e) {
      return await failSend(`Could not record the send attempt, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`);
    }
    await log({ step: "document", outcome: "success", message: `Client page ready: ${link}`, details: { link } });

    // The access code comes from the id of THIS attempt: if it succeeds it is the latest success, so the code in the email is the one the page expects.
    const code = deps.linkSecret ? linkCode(deps.linkSecret, attemptId) : undefined;
    const { text, html } = buildClientEmail({ ...emailFields, code });

    let result;
    try {
      emailStarted = true;
      result = await deps.sendEmail({ to, subject, text, html, idempotencyKey: key });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      try { await store.finishAttempt(attemptId, { outcome: "failure", error: message }); } catch (e2) {
        warnings.push(`The attempt record could not be updated: ${e2 instanceof Error ? e2.message : String(e2)}`);
      }
      return await failSend(message, { attempt_id: attemptId });
    }

    // The email is out. From here a failure must NOT mark the send as failed (a retry would send twice).
    try {
      await store.finishAttempt(attemptId, { outcome: "success", providerMessageId: result.messageId });
    } catch (e) {
      const m = `The email was sent, but its attempt record could not be updated: ${e instanceof Error ? e.message : String(e)}`;
      console.error(JSON.stringify({ level: "error", event: "send_attempt_update_failed", proposalId, attemptId, message: m }));
      warnings.push(m);
    }
    try {
      await store.updateProposal(proposalId, { status: "sent", sent_at: now().toISOString(), ...clearLastError(p.last_error, "send") });
    } catch (e) {
      const message = `The email was sent (message id ${result.messageId}) but the proposal status could not be saved: ${e instanceof Error ? e.message : String(e)}. Do not send it again; the status will be corrected when you try again after 5 minutes.`;
      await log({ step: "send", outcome: "failure", message, details: { to, provider: result.provider, message_id: result.messageId, idempotency_key: key } });
      throw new DeliveryError("failed", message, warnings);
    }
    await log({
      step: "send", outcome: "success", message: `Sent to ${to} via ${result.provider}`,
      details: { to, provider: result.provider, message_id: result.messageId, idempotency_key: key, link },
    });
    return { to, provider: result.provider, messageId: result.messageId, link, warnings };
  } catch (err) {
    if (err instanceof DeliveryError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "send_unexpected_error", proposalId, message }));
    // Unexpected error. If this call took the claim and the email was never started, release it as send_failed
    // so the proposal is never left in 'sending' with no explanation. If the email may have gone out, leave
    // 'sending' (a retry after 5 minutes finds the success record and does not send again) but say why.
    const at = now().toISOString();
    const releasable = claimedByUs && !emailStarted;
    try {
      await store.updateProposal(proposalId, { ...(releasable ? { status: "send_failed" } : {}), last_error: { step: "send", message, at } });
    } catch { /* the failure event below still records it */ }
    await log({ step: "send", outcome: "failure", message, details: { released_claim: releasable } });
    throw new DeliveryError("failed", message, warnings);
  }
}
