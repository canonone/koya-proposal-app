"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { addMaterials } from "@/lib/materials";
import { selectedFiles } from "@/lib/validation/files";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function addMaterial(formData: FormData) {
  const { user } = await requireSession();
  const id = String(formData.get("proposal_id") ?? "");
  const back = (notice: string) => redirect(`/proposals/${id}?notice=${encodeURIComponent(notice.slice(0, 1500))}`);
  if (!UUID_RE.test(id)) redirect("/proposals");

  const { data: p } = await createAdminClient()
    .from("proposals").select("created_by, status").eq("id", id).single();
  if (!p || p.created_by !== user.id) redirect("/proposals");
  if (!["draft", "changes_requested"].includes(p.status)) {
    back("Materials can only be added while the proposal is a draft or has changes requested.");
  }

  const files = selectedFiles(formData.getAll("files"));
  const pasted = String(formData.get("pasted_text") ?? "");
  if (!pasted.trim() && files.length === 0) back("Paste some text or choose a file first.");

  const res = await addMaterials({ proposalId: id, actorId: user.id, pasted, files });
  back(res.errors.length ? res.errors.join("\n") : `Added ${res.added} item${res.added === 1 ? "" : "s"}.`);
}
