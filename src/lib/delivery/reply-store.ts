import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/events";
import type { EventInput } from "@/lib/sections/service";
import type { ClientReplyStore, ReplyTarget } from "./client-reply";

/** Supabase-backed store (service role) for client replies on the public page. Selects only the fields it needs. */
export function createReplyStore(): ClientReplyStore {
  const admin = () => createAdminClient();
  return {
    async findReplyTarget(token): Promise<ReplyTarget | null> {
      const { data, error } = await admin().from("proposals")
        .select("id, status, company_name, client_name, created_by, salesperson_name").eq("share_token", token).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ReplyTarget | null) ?? null;
    },
    async insertClientEvent(e) {
      const { data, error } = await admin().from("proposal_events").insert({
        proposal_id: e.proposalId, step: "document", outcome: "success", message: e.message, details: e.details, actor_id: null,
      }).select("id").single();
      if (error) throw new Error(error.message);
      return data.id as string;
    },
    async listClientEventIds(proposalId, kind) {
      const { data, error } = await admin().from("proposal_events").select("id")
        .eq("proposal_id", proposalId).eq("step", "document").eq("outcome", "success").eq("details->>event", kind)
        .order("created_at", { ascending: true }).order("id", { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => r.id as string);
    },
    async deleteEvent(id) {
      const { error } = await admin().from("proposal_events").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    async getClientState(proposalId) {
      const { data, error } = await admin().from("proposal_events").select("created_at, details")
        .eq("proposal_id", proposalId).eq("step", "document").eq("outcome", "success")
        .in("details->>event", ["client_accepted", "client_comment"]).order("created_at", { ascending: true });
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      const acceptedAt = rows.find((r) => (r.details as { event?: string } | null)?.event === "client_accepted")?.created_at as string | undefined;
      return { acceptedAt: acceptedAt ?? null, commentCount: rows.filter((r) => (r.details as { event?: string } | null)?.event === "client_comment").length };
    },
    async getLatestSuccessAttemptId(proposalId) {
      const { data, error } = await admin().from("send_attempts").select("id")
        .eq("proposal_id", proposalId).eq("outcome", "success").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.id as string | undefined) ?? null;
    },
    async getOwnerEmail(userId) {
      const { data, error } = await admin().from("profiles").select("email").eq("id", userId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.email as string | null) ?? null;
    },
    logEvent: (e: EventInput) => logEvent({ ...e }),
  };
}
