import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { NOTIFY_EVENT, type NotifyDeps } from "./notify";

/** Supabase-backed dependencies for the manager notification (service role). */
export function createNotifyDeps(): NotifyDeps {
  // The admin client is created inside each method, so a missing key can never break the submit itself.
  return {
    sendEmail,
    baseUrl: process.env.APP_BASE_URL ?? "",
    async listManagers() {
      const { data, error } = await createAdminClient().from("profiles").select("id, email, full_name").eq("role", "manager");
      if (error) throw new Error(`Could not list managers: ${error.message}`);
      return (data ?? []) as { id: string; email: string | null; full_name: string | null }[];
    },
    async alreadyNotified(proposalId, round) {
      const { data, error } = await createAdminClient().from("proposal_events").select("id")
        .eq("proposal_id", proposalId).eq("step", "submit")
        .eq("details->>event", NOTIFY_EVENT).eq("details->>round", String(round)).limit(1);
      if (error) throw new Error(`Could not check earlier notifications: ${error.message}`);
      return (data ?? []).length > 0;
    },
  };
}
