// Time budget for Claude calls (generation and regeneration).
//
// A serverless function has a hard limit (maxDuration = 60 s), so the whole action must finish inside about 55 s:
//  - each attempt gets at most CLAUDE_TIMEOUT_MS (default 25 s);
//  - an attempt that TIMED OUT, or that took more than 20 s, is never retried;
//  - a retry only gets what is left of a 50 s Claude budget, whatever CLAUDE_TIMEOUT_MS says.
// Worst case with the defaults: a 20 s attempt, then a 25 s retry = 45 s, plus database work.

import type { CallModel, ModelCallResult } from "./types";

export const DEFAULT_TIMEOUT_MS = 25_000;
export const SLOW_ATTEMPT_MS = 20_000;
export const TOTAL_BUDGET_MS = 50_000;
const MIN_TIMEOUT_MS = 1_000;

export class ClaudeTimeoutError extends Error {
  constructor(public ms: number) {
    super(`Claude did not answer within ${Math.round(ms / 1000)} seconds`);
    this.name = "ClaudeTimeoutError";
  }
}

/** CLAUDE_TIMEOUT_MS, or the default when it is missing or not a positive number. Never above the total budget. */
export function claudeTimeoutMs(raw: string | undefined = process.env.CLAUDE_TIMEOUT_MS): number {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.max(Math.round(n), MIN_TIMEOUT_MS), TOTAL_BUDGET_MS);
}

/** The timeout for an attempt that starts `elapsedMs` after the action began. */
export function attemptTimeoutMs(configuredMs: number, elapsedMs: number): number {
  return Math.max(MIN_TIMEOUT_MS, Math.min(configuredMs, TOTAL_BUDGET_MS - elapsedMs));
}

/** A failed-validation attempt may be retried only if it did not time out and was not slow. */
export function mayRetry(attemptMs: number, timedOut: boolean): boolean {
  return !timedOut && attemptMs <= SLOW_ATTEMPT_MS;
}

/**
 * Calls the model with a hard timeout. On timeout the request is aborted (when the call supports it) and
 * ClaudeTimeoutError is thrown, even if the call itself ignores the abort signal.
 */
export async function callWithTimeout(
  callModel: CallModel, args: { system: string; user: string }, timeoutMs: number,
): Promise<ModelCallResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new ClaudeTimeoutError(timeoutMs)); }, timeoutMs);
  });
  try {
    return await Promise.race([callModel({ ...args, signal: controller.signal, timeoutMs }), timeout]);
  } catch (err) {
    // The SDK's own request timeout (same limit) is a timeout too, not a connection problem to retry.
    if ((err as { name?: unknown })?.name === "APIConnectionTimeoutError") throw new ClaudeTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// A quick, retryable API failure (overloaded, rate limited, server error, dropped connection) is retried ONCE,
// but only if it failed fast and enough of the time budget is left for a full attempt.
export const QUICK_FAILURE_MS = 10_000;
export const MIN_RETRY_BUDGET_MS = 25_000;
export const RETRYABLE_STATUSES = [429, 500, 502, 503, 529];
const RETRYABLE_CODES = ["ECONNRESET", "ECONNREFUSED", "EPIPE", "ENOTFOUND", "EAI_AGAIN"];

export type ApiErrorInfo = { status: number | null; retryable: boolean };

/** HTTP status (if any) and whether the failure is the kind worth one quick retry. A 401 or 400 never is. */
export function apiErrorInfo(err: unknown): ApiErrorInfo {
  const e = (err ?? {}) as { status?: unknown; name?: unknown; code?: unknown; cause?: { code?: unknown } };
  const status = typeof e.status === "number" ? e.status : null;
  if (status !== null) return { status, retryable: RETRYABLE_STATUSES.includes(status) };
  const code = String(e.code ?? e.cause?.code ?? "");
  const connection = e.name === "APIConnectionError" || RETRYABLE_CODES.includes(code);
  return { status: null, retryable: connection };
}

/** May a failed attempt be retried: it failed in under 10 s, and at least 25 s of the 50 s budget remain. */
export function mayRetryApiError(info: ApiErrorInfo, attemptMs: number, elapsedMs: number): boolean {
  return info.retryable && attemptMs < QUICK_FAILURE_MS && TOTAL_BUDGET_MS - elapsedMs >= MIN_RETRY_BUDGET_MS;
}

/** The reason recorded in event details and attempt_log. */
export const TIMEOUT_REASON = "timeout";
export function timeoutReasons(err: ClaudeTimeoutError): string[] {
  return [TIMEOUT_REASON, err.message];
}
