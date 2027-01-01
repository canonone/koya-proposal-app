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
  /** null for events written by the public client page, where nobody is signed in. */
  actorId: string | null;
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
    // Structured so it can be searched in the server log.
    console.error(JSON.stringify({ level: "error", event: "proposal_event_write_failed", proposalId: e.proposalId, step: e.step, outcome: e.outcome, message: msg }));
    return `Logging failed: ${msg}`;
  }
}
