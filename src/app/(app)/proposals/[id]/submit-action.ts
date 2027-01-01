"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireSession } from "@/lib/session";
import { createSupabaseStore } from "@/lib/sections/store";
import { ApprovalError, submitForApproval } from "@/lib/approval/service";
import { createNotifyDeps } from "@/lib/approval/notify-deps";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner submits a proposal for approval. Role, status and blockers are re-checked in the service. */
export async function submitProposal(formData: FormData) {
  const { user, role, email } = await requireSession();
  const id = String(formData.get("proposal_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/proposals");

  let notice: string;
  let ok = false;
  try {
    const r = await submitForApproval(
      { store: createSupabaseStore(), notify: createNotifyDeps(), schedule: (fn) => after(fn) },
      { id: user.id, role, email }, id);
    notice = ["Submitted for approval. Waiting for a manager.", ...r.warnings].join("\n");
    ok = r.warnings.length === 0;
  } catch (err) {
    const step = err instanceof ApprovalError ? err.step : "submit";
    if (!(err instanceof ApprovalError)) console.error("[submit] unexpected error:", err);
    notice = `Failed at step "${step}": ${err instanceof Error ? err.message : String(err)}`;
  }
  redirect(`/proposals/${id}?notice=${encodeURIComponent(notice.slice(0, 1500))}${ok ? "&ok=1" : ""}`);
}
