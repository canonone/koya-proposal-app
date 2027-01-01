"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { createSupabaseStore } from "@/lib/sections/store";
import { approveProposal, ApprovalError, requestChanges, type ActionResult } from "@/lib/approval/service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function run(
  formData: FormData, step: "approve" | "reject", okMessage: string,
  fn: (d: { store: ReturnType<typeof createSupabaseStore> }, a: { id: string; role: string | null; email: string }, id: string, comment: string) => Promise<ActionResult>,
) {
  const { user, role, email } = await requireSession();
  const id = String(formData.get("proposal_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/approvals");
  const comment = String(formData.get("comment") ?? "");

  try {
    const r = await fn({ store: createSupabaseStore() }, { id: user.id, role, email }, id, comment);
    const notice = [okMessage, ...r.warnings].join("\n");
    redirect(`/approvals?notice=${encodeURIComponent(notice)}${r.warnings.length ? "" : "&ok=1"}`);
  } catch (err) {
    if (err instanceof Error && "digest" in err) throw err; // Next's redirect signal
    if (!(err instanceof ApprovalError)) console.error(`[${step}] unexpected error:`, err);
    const message = err instanceof Error ? err.message : String(err);
    // Stay on the review page and show the step and the real message.
    redirect(`/approvals/${id}?notice=${encodeURIComponent(`Failed at step "${step}": ${message}`.slice(0, 1500))}`);
  }
}

export async function approveAction(formData: FormData) {
  await run(formData, "approve", "Approved.", (d, a, id, c) => approveProposal(d, a, id, c));
}

export async function requestChangesAction(formData: FormData) {
  await run(formData, "reject", "Changes requested. The salesperson can edit the proposal again.", (d, a, id, c) => requestChanges(d, a, id, c));
}
