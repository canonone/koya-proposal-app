import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/events";
import type { MaterialData } from "@/lib/generation/types";
import type { ApprovalStore } from "@/lib/approval/service";
import type { EventInput, ProposalRow, SectionRow, SectionStore } from "./service";

/** Supabase-backed store (service role). Writes to sections go through the two SQL functions from migration 0002. */
export function createSupabaseStore(): SectionStore & ApprovalStore {
  const admin = createAdminClient();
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
    async getMaterials(proposalId): Promise<MaterialData[]> {
      const { data, error } = await admin.from("proposal_materials").select("filename, extracted_text, created_at")
        .eq("proposal_id", proposalId).order("created_at");
      if (error) throw new Error(error.message);
      return (data ?? []).filter((m) => m.extracted_text)
        .map((m) => ({ name: (m.filename as string | null) ?? "pasted text", text: m.extracted_text as string }));
    },
    async saveVersion(a) {
      const { data, error } = await admin.rpc("save_section_version", {
        p_proposal_id: a.proposalId, p_section_key: a.key, p_title: a.title, p_content: a.content,
        p_source: a.source, p_instruction: a.instruction,
      });
      if (error) throw new Error(`Could not save the new version: ${error.message}`);
      return data as SectionRow;
    },
    async setCurrentVersion(proposalId, key, version) {
      const { data, error } = await admin.rpc("set_current_section_version", {
        p_proposal_id: proposalId, p_section_key: key, p_version: version,
      });
      if (error) throw new Error(`Could not change the current version: ${error.message}`);
      return data as SectionRow;
    },
    /** One conditional UPDATE ... WHERE status IN (...) RETURNING *. Null means the status did not match. */
    async transition(id, from, patch) {
      const { data, error } = await admin.from("proposals").update(patch).eq("id", id).in("status", from).select().maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ProposalRow | null) ?? null;
    },
    async updateProposal(id, patch) {
      const { error } = await admin.from("proposals").update(patch).eq("id", id);
      if (error) throw new Error(error.message);
    },
    logEvent: (e: EventInput) => logEvent({ ...e }),
  };
}
