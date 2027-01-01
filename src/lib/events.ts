import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export type EventStep =
  | "intake" | "material" | "generate" | "regenerate" | "edit" | "submit"
  | "approve" | "reject" | "document" | "send" | "log";

/**
 * Writes a proposal_events row. Never throws. Returns an error message when the log write
 * fails (also written to the server log) so the caller can show it.
 */
export async function logEvent(e: {
  proposalId: string;
  step: EventStep;
  outcome: "success" | "failure";
  message: string;
  details?: Record<string, unknown>;
  actorId: string;
}): Promise<string | null> {
  try {
    const { error } = await createAdminClient().from("proposal_events").insert({
      proposal_id: e.proposalId,
      step: e.step,
      outcome: e.outcome,
      message: e.message,
      details: e.details ?? null,
      actor_id: e.actorId,
    });
    if (error) throw new Error(error.message);
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[log] failed to write ${e.step}/${e.outcome} event for ${e.proposalId}: ${msg}`);
    return `Logging failed: ${msg}`;
  }
}
