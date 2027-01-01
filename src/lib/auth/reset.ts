// Self-service password reset (pure logic; the Supabase calls are injected).

export const RESET_SENT_MESSAGE = "If an account exists for that email, a reset link has been sent.";
export const RATE_LIMIT_MESSAGE = "Too many requests. Try again in a minute.";
/** The ONLY place /auth/confirm may send the user. Anything else becomes this (prevents open redirects). */
export const RESET_PATH = "/reset-password";
/** Cookie set by /auth/confirm: the reset page works only right after a verified recovery link. */
export const RECOVERY_COOKIE = "pw_recovery";

/** Fixed notices, selected by a short code in the URL, so a link can never put free text on the page. */
export const NOTICES: Record<string, string> = {
  invalid_link: "That link is invalid or has expired. Request a new one.",
  password_updated: "Password updated. Sign in with your new password.",
};
export const noticeFor = (code: string | undefined): string | null =>
  code && Object.hasOwn(NOTICES, code) ? NOTICES[code] : null; // own keys only: "constructor" must not match

export type ResetError = { status?: number; code?: string; message?: string } | null;
export type ResetDeps = {
  sendReset(email: string): Promise<{ error: ResetError }>;
  /** Server log line. Never receives the address itself, only its domain. */
  log(line: Record<string, unknown>): void;
};

export const emailDomain = (email: string): string => {
  const i = email.lastIndexOf("@");
  return i === -1 ? "(invalid)" : email.slice(i + 1).toLowerCase();
};

const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export function isRateLimit(e: NonNullable<ResetError>): boolean {
  return e.status === 429 || e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit" || /rate limit/i.test(e.message ?? "");
}

/**
 * Always answers with the same message, whether or not the address has an account (and even if it is not an
 * address), so the form cannot be used to find out who has an account. Only a rate limit gets its own message.
 */
export async function requestPasswordReset(deps: ResetDeps, rawEmail: string): Promise<{ message: string; rateLimited: boolean }> {
  const email = rawEmail.trim().toLowerCase();
  if (!looksLikeEmail(email)) return { message: RESET_SENT_MESSAGE, rateLimited: false };
  try {
    const { error } = await deps.sendReset(email);
    if (error) {
      if (isRateLimit(error)) return { message: RATE_LIMIT_MESSAGE, rateLimited: true };
      deps.log({ level: "error", event: "password_reset_request_failed", domain: emailDomain(email), status: error.status ?? null, code: error.code ?? null });
    }
  } catch (err) {
    deps.log({ level: "error", event: "password_reset_request_threw", domain: emailDomain(email), error: err instanceof Error ? err.name : "unknown" });
  }
  return { message: RESET_SENT_MESSAGE, rateLimited: false };
}

/**
 * Reads the /auth/confirm query. Only type=recovery with a token is accepted. `next` is an allow-list of ONE path:
 * whatever the link says (another path, another site, "//evil.example"), the destination is RESET_PATH.
 */
export function resolveConfirm(params: { get(name: string): string | null }): { ok: boolean; tokenHash: string; next: typeof RESET_PATH } {
  const tokenHash = params.get("token_hash") ?? "";
  return { ok: params.get("type") === "recovery" && tokenHash.length > 0 && tokenHash.length <= 500, tokenHash, next: RESET_PATH };
}
