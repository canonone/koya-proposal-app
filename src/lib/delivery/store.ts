import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/events";
import type { EventInput, ProposalRow, SectionRow } from "@/lib/sections/service";
import type { ClientPageStore, PublicProposal } from "./client-page";
import type { DeliveryStore, Versions } from "./service";

/** Supabase-backed store (service role) for sending and for the public client page. */
export function createDeliveryStore(): DeliveryStore & ClientPageStore {
  const admin = createAdminClient();

  async function approvedVersions(proposalId: string): Promise<Versions | null> {
    const { data, error } = await admin.from("proposal_events").select("details")
      .eq("proposal_id", proposalId).eq("step", "approve").eq("outcome", "success")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    const v = (data?.details as { versions?: Versions } | null)?.versions;
    return v && typeof v === "object" ? v : null;
  }

  return {
    async getProposal(id) {
      const { data, error } = await admin.from("proposals").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ProposalRow | null) ?? null;
    },
    async getCurrentSections(proposalId) {
      const { data, error } = await admin.from("proposal_sections").select("*").eq("proposal_id", proposalId).eq("is_current", true);
      if (error) throw new Error(error.message);
      return (data ?? []) as SectionRow[];
    },
    getApprovedVersions: approvedVersions,
    async claim(id) {
      // ONE SQL statement (migration 0003): claims only a sendable proposal, or a 'sending' claim older than 5 minutes.
      const { data, error } = await admin.rpc("claim_proposal_send", { p_proposal_id: id });
      if (error) throw new Error(`Could not claim the send: ${error.message}`);
      // No row claimed: the function returns NULL (guard against an all-null row as well).
      const row = data as ProposalRow | null;
      return row && row.id ? row : null;
    },
    async updateProposal(id, patch) {
      const { error } = await admin.from("proposals").update(patch).eq("id", id);
      if (error) throw new Error(error.message);
    },
    async getLatestSuccessAttemptId(proposalId) {
      const { data, error } = await admin.from("send_attempts").select("id")
        .eq("proposal_id", proposalId).eq("outcome", "success").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.id as string | undefined) ?? null;
    },
    async hasSuccessfulAttempt(key) {
      const { data, error } = await admin.from("send_attempts").select("id").eq("idempotency_key", key).eq("outcome", "success").limit(1);
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async insertAttempt(a) {
      const { data, error } = await admin.from("send_attempts").insert({
        proposal_id: a.proposalId, provider: a.provider, to_email: a.to, subject: a.subject,
        outcome: "pending", idempotency_key: a.idempotencyKey,
      }).select("id").single();
      if (error) throw new Error(error.message);
      return data.id as string;
    },
    async finishAttempt(id, r) {
      const { error } = await admin.from("send_attempts")
        .update({ outcome: r.outcome, provider_message_id: r.providerMessageId ?? null, error: r.error ?? null }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    logEvent: (e: EventInput) => logEvent({ ...e }),

    // ---- public client page: select only the fields the page may show
    async findByToken(token): Promise<PublicProposal | null> {
      const { data, error } = await admin.from("proposals")
        .select("id, status, company_name, salesperson_name, approved_at, last_error").eq("share_token", token).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as PublicProposal | null) ?? null;
    },
    async getSectionVersions(proposalId, versions) {
      const { data, error } = await admin.from("proposal_sections").select("*").eq("proposal_id", proposalId);
      if (error) throw new Error(error.message);
      return ((data ?? []) as SectionRow[]).filter((r) => versions[r.section_key] === r.version);
    },
  };
}
