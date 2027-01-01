// Client acceptance and comments on the public page /p/<token> (no login).
// Pure logic over an injected store, so the tests use fakes.
//
// Events are stored as step "document" with details.event = "client_accepted" | "client_comment"
// (the step column only allows the values from migration 0001; this feature adds no migration).
// The status model is NOT changed: accepting is an event, never a status.
//
// Race safety without a unique index: write the event, then read the ordered list back. The first
// "client_accepted" event wins; a comment beyond the fifth is removed again. Concurrent requests
// therefore agree on the same winner.

import { buildClientReplyNotice } from "../email/template";
import type { SendEmail } from "../email/types";
import type { EventInput } from "../sections/service";
import { verifyUnlockCookie } from "./link-code";

export const MAX_CLIENT_COMMENT = 1000;
export const MAX_CLIENT_COMMENTS = 5;
export const REPLY_STATUS = "sent";
export const ALREADY_ACCEPTED = "Already accepted.";
export const NOT_OPEN = "This proposal is not open for replies. The link may be wrong, or the proposal is no longer available.";
export const CODE_NEEDED = "Please enter the access code from your email to reply.";
export const SAVE_FAILED = "Your reply could not be saved because of a problem on our side. Please try again later or contact Koya Talent.";

export type ClientEventKind = "client_accepted" | "client_comment";
export const NOTIFY_SALESPERSON_EVENT = "notify_salesperson";

/** The few fields the reply needs. Never returned to the page. */
export type ReplyTarget = {
  id: string; status: string; company_name: string; client_name: string; created_by: string; salesperson_name: string;
};

export interface ClientReplyStore {
  findReplyTarget(token: string): Promise<ReplyTarget | null>;
  /** Inserts the event and returns its id. */
  insertClientEvent(e: { proposalId: string; kind: ClientEventKind; message: string; details: Record<string, unknown> }): Promise<string>;
  /** Ids of this kind's events for the proposal, oldest first. */
  listClientEventIds(proposalId: string, kind: ClientEventKind): Promise<string[]>;
  deleteEvent(id: string): Promise<void>;
  /** When the first client_accepted event was written, and how many comments exist. */
  getClientState(proposalId: string): Promise<{ acceptedAt: string | null; commentCount: number }>;
  /** The id of the newest successful send attempt, or null. Only used when the access code is on. */
  getLatestSuccessAttemptId(proposalId: string): Promise<string | null>;
  /** The email address of the proposal's owner, or null. */
  getOwnerEmail(userId: string): Promise<string | null>;
  /** Returns an error message when the log write fails, otherwise null. Never throws. */
  logEvent(e: EventInput): Promise<string | null>;
}

export type ReplyDeps = {
  store: ClientReplyStore;
  sendEmail: SendEmail;
  /** APP_BASE_URL, used for the link in the salesperson's email. */
  baseUrl: string;
  /** Access code feature. When set, a reply needs the unlock cookie for this token. Undefined means the feature is off. */
  access?: { secret: string; cookie: string | undefined };
  /** Runs the email later (for example Next's after()). Without it the email is awaited inline. */
  schedule?: (fn: () => Promise<void>) => void;
};

/** `ok: false` is a refusal or failure; the message is safe to show to the client. */
export type ReplyResult = { ok: boolean; message: string; /** true when the proposal is accepted (now or before) */ accepted?: boolean };

const TOKEN_RE = /^[A-Za-z0-9_-]{16,200}$/;

/** Trims, normalises line breaks and drops control characters. The text is only ever shown as text, never as HTML. */
export function cleanComment(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

export function commentError(text: string, required: boolean): string | null {
  if (required && !text) return "Please write a comment first.";
  if (text.length > MAX_CLIENT_COMMENT) return `The comment is too long (${text.length} characters). The limit is ${MAX_CLIENT_COMMENT}.`;
  return null;
}

function serverLog(event: string, proposalId: string | null, message: string) {
  console.error(JSON.stringify({ level: "error", event, proposalId, message }));
}

async function findOpen(store: ClientReplyStore, token: string): Promise<ReplyTarget | null> {
  if (!TOKEN_RE.test(token)) return null; // cannot be one of ours: no database call
  const t = await store.findReplyTarget(token);
  return t && t.status === REPLY_STATUS ? t : null;
}

/** With the access code on, a reply needs the unlock cookie made for this token and the latest successful attempt. */
async function hasAccess(deps: ReplyDeps, token: string, t: ReplyTarget): Promise<boolean> {
  if (!deps.access) return true;
  const attemptId = await deps.store.getLatestSuccessAttemptId(t.id);
  return !!attemptId && verifyUnlockCookie(deps.access.secret, token, attemptId, deps.access.cookie);
}

/** What the public page needs to decide what to show. Only for a proposal whose status is "sent". */
export async function loadReplyState(store: ClientReplyStore, token: string): Promise<{ canReply: boolean; accepted: boolean; acceptedAt: string | null; commentsLeft: number }> {
  const closed = { canReply: false, accepted: false, acceptedAt: null, commentsLeft: 0 };
  const t = await findOpen(store, token);
  if (!t) return closed;
  const s = await store.getClientState(t.id);
  return { canReply: true, accepted: s.acceptedAt !== null, acceptedAt: s.acceptedAt, commentsLeft: Math.max(0, MAX_CLIENT_COMMENTS - s.commentCount) };
}

// ------------------------------------------------------ email to the salesperson
/** Best effort. Never throws: a failure is an event and a server-log line, and never fails the client's action. */
async function notifySalesperson(deps: ReplyDeps, t: ReplyTarget, kind: "accepted" | "commented", comment: string | undefined): Promise<void> {
  const record = (outcome: "success" | "failure", message: string) =>
    deps.store.logEvent({ proposalId: t.id, step: "document", outcome, message, actorId: null, details: { event: NOTIFY_SALESPERSON_EVENT, kind } });
  try {
    const base = deps.baseUrl.replace(/\/+$/, "");
    if (!base) {
      const message = "The salesperson was not emailed: APP_BASE_URL is not set, so the link cannot be built.";
      serverLog("notify_salesperson_failed", t.id, message);
      await record("failure", message);
      return;
    }
    const to = (await deps.store.getOwnerEmail(t.created_by))?.trim();
    if (!to) {
      const message = "The salesperson was not emailed: the proposal's owner has no email address.";
      serverLog("notify_salesperson_failed", t.id, message);
      await record("failure", message);
      return;
    }
    const { subject, text, html } = buildClientReplyNotice({
      kind, companyName: t.company_name, clientName: t.client_name, comment, link: `${base}/proposals/${t.id}`,
    });
    await deps.sendEmail({ to, subject, text, html, idempotencyKey: `${t.id}-client-${kind}-${Date.now()}` });
    await record("success", `Emailed the salesperson (client ${kind})`);
  } catch (e) {
    const message = `The salesperson was not emailed: ${e instanceof Error ? e.message : String(e)}`;
    serverLog("notify_salesperson_failed", t.id, message);
    try { await record("failure", message); } catch { /* already in the server log */ }
  }
}

async function scheduleNotice(deps: ReplyDeps, t: ReplyTarget, kind: "accepted" | "commented", comment?: string): Promise<void> {
  const run = () => notifySalesperson(deps, t, kind, comment);
  try {
    if (deps.schedule) deps.schedule(run); else await run();
  } catch (e) {
    serverLog("notify_salesperson_schedule_failed", t.id, e instanceof Error ? e.message : String(e));
  }
}

// ------------------------------------------------------------------ comments
type Saved = { saved: true } | { saved: false; reason: string };

async function saveComment(store: ClientReplyStore, t: ReplyTarget, text: string): Promise<Saved> {
  const existing = await store.listClientEventIds(t.id, "client_comment");
  if (existing.length >= MAX_CLIENT_COMMENTS) return { saved: false, reason: `This proposal already has the maximum of ${MAX_CLIENT_COMMENTS} comments.` };
  const id = await store.insertClientEvent({ proposalId: t.id, kind: "client_comment", message: `Client comment: ${text}`, details: { event: "client_comment", text } });
  // Two requests can pass the check above together: keep only the first five, in insertion order.
  const ids = await store.listClientEventIds(t.id, "client_comment");
  if (ids.indexOf(id) >= MAX_CLIENT_COMMENTS) {
    await store.deleteEvent(id);
    return { saved: false, reason: `This proposal already has the maximum of ${MAX_CLIENT_COMMENTS} comments.` };
  }
  return { saved: true };
}

export async function commentOnProposal(deps: ReplyDeps, token: string, rawComment: string): Promise<ReplyResult> {
  const text = cleanComment(rawComment);
  const invalid = commentError(text, true);
  if (invalid) return { ok: false, message: invalid };
  let t: ReplyTarget | null = null;
  try {
    t = await findOpen(deps.store, token);
    if (!t) return { ok: false, message: NOT_OPEN };
    if (!(await hasAccess(deps, token, t))) return { ok: false, message: CODE_NEEDED };
    const r = await saveComment(deps.store, t, text);
    if (!r.saved) return { ok: false, message: r.reason };
    await scheduleNotice(deps, t, "commented", text);
    return { ok: true, message: "Thank you. Your comment has been sent to the Koya Talent team." };
  } catch (e) {
    return failed(deps.store, t, "client_comment", e);
  }
}

// ------------------------------------------------------------------- accept
export async function acceptProposal(deps: ReplyDeps, token: string, rawComment = ""): Promise<ReplyResult> {
  const text = cleanComment(rawComment);
  const invalid = commentError(text, false);
  if (invalid) return { ok: false, message: invalid };
  let t: ReplyTarget | null = null;
  try {
    t = await findOpen(deps.store, token);
    if (!t) return { ok: false, message: NOT_OPEN };
    if (!(await hasAccess(deps, token, t))) return { ok: false, message: CODE_NEEDED };
    if ((await deps.store.listClientEventIds(t.id, "client_accepted")).length > 0) return { ok: true, accepted: true, message: ALREADY_ACCEPTED };

    const id = await deps.store.insertClientEvent({ proposalId: t.id, kind: "client_accepted", message: "Client accepted the proposal", details: { event: "client_accepted" } });
    // Two clicks at once both insert: the earliest event wins and the other one is removed.
    const ids = await deps.store.listClientEventIds(t.id, "client_accepted");
    if (ids[0] !== id) {
      await deps.store.deleteEvent(id);
      return { ok: true, accepted: true, message: ALREADY_ACCEPTED };
    }

    // An optional note typed next to the button is kept as a comment, within the same limits.
    let note = "";
    let kept: string | undefined;
    if (text) {
      const r = await saveComment(deps.store, t, text);
      if (r.saved) kept = text; else note = ` Your comment could not be saved: ${r.reason}`;
    }
    await scheduleNotice(deps, t, "accepted", kept);
    return { ok: true, accepted: true, message: `Thank you. You have accepted this proposal and the Koya Talent team has been told.${note}` };
  } catch (e) {
    return failed(deps.store, t, "client_accepted", e);
  }
}

async function failed(store: ClientReplyStore, t: ReplyTarget | null, kind: ClientEventKind, e: unknown): Promise<ReplyResult> {
  const message = e instanceof Error ? e.message : String(e);
  serverLog("client_reply_failed", t?.id ?? null, `${kind}: ${message}`);
  if (t) {
    try {
      await store.logEvent({ proposalId: t.id, step: "document", outcome: "failure", actorId: null, message: `Client reply failed (${kind}): ${message}`, details: { event: kind, error: message } });
    } catch { /* already in the server log */ }
  }
  return { ok: false, message: SAVE_FAILED };
}
