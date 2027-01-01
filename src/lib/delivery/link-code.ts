// Client link access code: CALCULATED, never stored.
// code = 10 characters derived from HMAC-SHA256(LINK_CODE_SECRET, <id of the latest successful send attempt>).
// The secret is passed in by the caller (it is read from the environment in link-secret.ts), so this file is pure.

import { createHmac, timingSafeEqual } from "node:crypto";

/** 32 characters, so one HMAC byte maps to one character without bias (no I, O, 0, 1). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 10;
export const UNLOCK_COOKIE = "koya_link";
export const UNLOCK_SECONDS = 24 * 60 * 60;
export const WRONG_CODE = "That code is not correct.";

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest();

export function linkCode(secret: string, attemptId: string): string {
  const bytes = hmac(secret, attemptId);
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** Upper-case, without spaces and dashes. */
export const normalizeCode = (input: string) => input.toUpperCase().replace(/[\s-]+/g, "");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verifyCode(secret: string, attemptId: string, input: string): boolean {
  return safeEqual(normalizeCode(input), linkCode(secret, attemptId));
}

/**
 * The unlock cookie: "<expiry seconds>.<HMAC(secret, token + attemptId + expiry)>".
 * It is tied to one token and one attempt, so a cookie from another link, or from before a re-send, is refused.
 * The expiry is inside the MAC so the server enforces the 24 hours itself, not only the browser.
 */
export function makeUnlockCookie(secret: string, token: string, attemptId: string, now: Date = new Date()): string {
  const exp = Math.floor(now.getTime() / 1000) + UNLOCK_SECONDS;
  return `${exp}.${hmac(secret, `${token}|${attemptId}|${exp}`).toString("hex")}`;
}

export function verifyUnlockCookie(secret: string, token: string, attemptId: string, value: string | undefined, now: Date = new Date()): boolean {
  if (!value) return false;
  const [expText, mac, ...rest] = value.split(".");
  if (rest.length > 0 || !/^\d{1,12}$/.test(expText ?? "") || !mac) return false;
  const exp = Number(expText);
  if (exp <= Math.floor(now.getTime() / 1000)) return false;
  return safeEqual(mac, hmac(secret, `${token}|${attemptId}|${exp}`).toString("hex"));
}

/** Who sees the "Client access code" row on the internal page: the owner, managers and admins, once the proposal is sent. */
export function canSeeLinkCode(a: { role: string; userId: string; ownerId: string; status: string }): boolean {
  if (a.status !== "sent") return false;
  return a.userId === a.ownerId || a.role === "manager" || a.role === "admin";
}

// ------------------------------------------------------------------ the gate
export interface LinkGateStore {
  findByToken(token: string): Promise<{ id: string; status: string } | null>;
  /** The id of the newest send attempt whose outcome is 'success', or null. */
  getLatestSuccessAttemptId(proposalId: string): Promise<string | null>;
}

const PUBLIC = ["approved", "sending", "sent", "send_failed"];
const TOKEN_RE = /^[A-Za-z0-9_-]{16,200}$/;

/**
 * "locked" only when the feature is ON, the proposal is viewable, a code exists (an email was sent) and the cookie is not valid.
 * Everything else is "open": feature OFF, unknown or unavailable proposals (the page shows its normal
 * "not available" notice, never the form), and a proposal that has not been sent yet (no code exists, and only its owner knows the link).
 */
export async function resolveGate(store: LinkGateStore, secret: string | undefined, token: string, cookie: string | undefined, now?: Date): Promise<"open" | "locked"> {
  if (!secret || !TOKEN_RE.test(token)) return "open";
  const p = await store.findByToken(token);
  if (!p || !PUBLIC.includes(p.status)) return "open";
  const attemptId = await store.getLatestSuccessAttemptId(p.id);
  if (!attemptId) return "open";
  return verifyUnlockCookie(secret, token, attemptId, cookie, now) ? "open" : "locked";
}

/** Checks a typed code. On success returns the cookie value to set. */
export async function unlockWithCode(store: LinkGateStore, secret: string, token: string, input: string, now?: Date): Promise<{ ok: true; cookie: string } | { ok: false }> {
  if (!TOKEN_RE.test(token)) return { ok: false };
  const p = await store.findByToken(token);
  if (!p || !PUBLIC.includes(p.status)) return { ok: false };
  const attemptId = await store.getLatestSuccessAttemptId(p.id);
  if (!attemptId || !verifyCode(secret, attemptId, input)) return { ok: false };
  return { ok: true, cookie: makeUnlockCookie(secret, token, attemptId, now) };
}
