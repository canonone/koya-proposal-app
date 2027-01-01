"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { addMaterials } from "@/lib/materials";
import { mayPerform } from "@/lib/roles";
import { selectedFiles, validateSubmitTotal } from "@/lib/validation/files";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function addMaterial(formData: FormData) {
  const { user, role } = await requireSession();
  const id = String(formData.get("proposal_id") ?? "");
  const back = (notice: string) => redirect(`/proposals/${id}?notice=${encodeURIComponent(notice.slice(0, 1500))}`);
  if (!UUID_RE.test(id)) redirect("/proposals");
  // Only salespeople change proposals (admins and managers are read-only here), whatever the row says.
  if (!mayPerform(role, "add_material")) back("Only the salesperson who owns a proposal can add material.");

  const { data: p, error: loadErr } = await createAdminClient()
    .from("proposals").select("created_by, status").eq("id", id).maybeSingle();
  if (loadErr) back(`Failed at step "material": could not load the proposal: ${loadErr.message}`);
  if (!p || p.created_by !== user.id) redirect("/proposals");
  if (!["draft", "changes_requested"].includes(p.status)) {
    back("Materials can only be added while the proposal is a draft or has changes requested.");
  }

  const files = selectedFiles(formData.getAll("files"));
  const pasted = String(formData.get("pasted_text") ?? "");
  if (!pasted.trim() && files.length === 0) back("Paste some text or choose a file first.");
  const totalMsg = validateSubmitTotal(files);
  if (totalMsg) back(totalMsg);

  let res: Awaited<ReturnType<typeof addMaterials>>;
  try {
    res = await addMaterials({ proposalId: id, actorId: user.id, pasted, files });
  } catch (err) {
    // addMaterials reports per-file problems itself; this is an unexpected failure. Say so instead of a blank page.
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "add_material_failed", proposalId: id, message }));
    return back(`Failed at step "material": ${message}`);
  }
  back(res.errors.length ? res.errors.join("\n") : `Added ${res.added} item${res.added === 1 ? "" : "s"}.`);
}
