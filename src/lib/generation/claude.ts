import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { CallModel } from "./types";

export const DEFAULT_MODEL = "claude-sonnet-5-5";

/**
 * Real Claude call. The key is read from ANTHROPIC_API_KEY by the SDK and never logged.
 * No temperature is set (this model family rejects non-default sampling values).
 * Thinking tokens count toward max_tokens, so the limit is generous and effort is low: the
 * task is structured writing from supplied facts, not hard reasoning.
 */
export const callClaude: CallModel = async ({ system, user }) => {
  const client = new Anthropic({ timeout: 120_000, maxRetries: 1 });
  const model = process.env.CLAUDE_MODEL || DEFAULT_MODEL;
  const maxTokens = Number(process.env.CLAUDE_MAX_TOKENS) || 8000;
  const effort = (process.env.CLAUDE_EFFORT as "low" | "medium" | "high" | undefined) || "low";

  const res = await client.messages.create({
    model,
    max_tokens: maxTokens,
    system,
    output_config: { effort },
    messages: [{ role: "user", content: user }],
  });

  if (res.stop_reason === "refusal") {
    throw new Error("Claude declined to answer this request (safety refusal)");
  }
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return {
    text,
    model: res.model,
    inputTokens: res.usage.input_tokens,
    outputTokens: res.usage.output_tokens,
    stopReason: res.stop_reason,
  };
};
