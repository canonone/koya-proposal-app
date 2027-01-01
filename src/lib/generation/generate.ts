import { apiErrorInfo, attemptTimeoutMs, callWithTimeout, mayRetryApiError, claudeTimeoutMs, ClaudeTimeoutError, mayRetry, SLOW_ATTEMPT_MS, timeoutReasons, TIMEOUT_REASON } from "./budget";
import { analyseSections, buildSourceText } from "./checks";
import { parseModelReply } from "./parse";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import { buildFallbackSections } from "./template";
import {
  SECTION_KEYS, SECTION_TITLES, type AttemptLog, type CallModel, type GeneratedSection, type GenerationResult,
  type IntakeData, type MaterialData,
} from "./types";

const MAX_ATTEMPTS = 2; // the first try plus one automatic retry

/**
 * Generates the six sections. Pure orchestration: the Claude call is injected, so tests mock it.
 * Never throws: when Claude is unreachable or still invalid after the retry, it returns the
 * labelled template fallback with the reason.
 */
export async function generateProposal(args: {
  intake: IntakeData;
  materials: MaterialData[];
  callModel: CallModel;
  /** Per-attempt timeout. Defaults to CLAUDE_TIMEOUT_MS (25 s). */
  timeoutMs?: number;
}): Promise<GenerationResult> {
  const started = Date.now();
  const { intake, materials, callModel } = args;
  const configuredTimeout = args.timeoutMs ?? claudeTimeoutMs();
  let timedOut = false;
  const { prompt, truncated } = buildUserPrompt(intake, materials);
  const source = buildSourceText(intake, materials);

  const attemptLog: AttemptLog[] = [];
  let attempts = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let model: string | null = null;
  let failureReason: string | null = null;
  let userPrompt = prompt;

  while (attempts < MAX_ATTEMPTS) {
    attempts++;
    const attemptStarted = Date.now();
    try {
      const reply = await callWithTimeout(callModel, { system: SYSTEM_PROMPT, user: userPrompt }, attemptTimeoutMs(configuredTimeout, attemptStarted - started));
      const tookMs = Date.now() - attemptStarted;
      model = reply.model;
      inputTokens += reply.inputTokens;
      outputTokens += reply.outputTokens;

      const parsed = parseModelReply(reply.text);
      const hitMaxTokens = reply.stopReason === "max_tokens";
      attemptLog.push({
        attempt: attempts, ok: parsed.ok, stopReason: reply.stopReason, durationMs: tookMs,
        inputTokens: reply.inputTokens, outputTokens: reply.outputTokens,
        reasons: parsed.ok ? [] : [...(hitMaxTokens ? ["truncated by max_tokens (stop_reason max_tokens)"] : []), ...parsed.reasons],
        ...(parsed.ok && parsed.repaired ? { repaired: true } : {}),
        ...(!parsed.ok && parsed.diagnostics ? { diagnostics: parsed.diagnostics } : {}),
      });
      if (parsed.ok) {
        const byKey = new Map(parsed.value.sections.map((s) => [s.key, s]));
        const sections: GeneratedSection[] = SECTION_KEYS.map((key) => ({
          key,
          title: SECTION_TITLES[key],
          content: byKey.get(key)!.content_md.trim(),
        }));
        return {
          sections,
          findings: analyseSections(sections, source, intake.estimated_pricing),
          materialsUsed: parsed.value.materials_used,
          usedFallback: false, failureReason: null, attempts, attemptLog, model, inputTokens, outputTokens,
          latencyMs: Date.now() - started, materialsTruncated: truncated, timedOut: false,
        };
      }
      failureReason = hitMaxTokens
        ? "Claude's reply was cut off (max_tokens reached)"
        : `Claude's ${parsed.error}`;
      if (!mayRetry(tookMs, false)) {
        // A slow attempt: another one could not finish inside the time limit. Use the template instead.
        const note = `slow attempt (${Math.round(tookMs / 1000)} s, over ${SLOW_ATTEMPT_MS / 1000} s): not retried`;
        attemptLog[attemptLog.length - 1].reasons.push(note);
        failureReason = `${failureReason} (${note})`;
        break;
      }
      userPrompt = `${prompt}\n\nYour previous reply was rejected: ${parsed.error}. Return one valid JSON object in the exact shape described, with all six sections, and nothing else.`;
    } catch (err) {
      if (err instanceof ClaudeTimeoutError) {
        // A timeout is never retried: the template fallback keeps the action inside the time limit.
        timedOut = true;
        failureReason = `${TIMEOUT_REASON}: ${err.message}`;
        attemptLog.push({ attempt: attempts, ok: false, stopReason: null, inputTokens: 0, outputTokens: 0,
          timedOut: true, durationMs: Date.now() - attemptStarted, reasons: timeoutReasons(err) });
        break;
      }
      const info = apiErrorInfo(err);
      const tookMs = Date.now() - attemptStarted;
      failureReason = `Claude request failed: ${err instanceof Error ? err.message : String(err)}${info.status ? ` (HTTP ${info.status})` : ""}`;
      attemptLog.push({ attempt: attempts, ok: false, stopReason: null, inputTokens: 0, outputTokens: 0,
        durationMs: tookMs, errorStatus: info.status, reasons: [`API error: ${failureReason}`] });
      // One quick retry for an overloaded / rate-limited / dropped connection, if there is time. A 401 or 400 never retries.
      if (attempts < MAX_ATTEMPTS && mayRetryApiError(info, tookMs, Date.now() - started)) continue;
      break;
    }
  }

  const sections = buildFallbackSections(intake);
  return {
    sections,
    findings: analyseSections(sections, source, intake.estimated_pricing),
    materialsUsed: [],
    usedFallback: true, failureReason, attempts, attemptLog, model, inputTokens, outputTokens,
    latencyMs: Date.now() - started, materialsTruncated: truncated, timedOut,
  };
}
