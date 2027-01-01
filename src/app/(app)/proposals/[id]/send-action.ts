"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { createDeliveryStore } from "@/lib/delivery/store";
import { DeliveryError, sendToClient } from "@/lib/delivery/service";
import { currentProvider, sendEmail } from "@/lib/email/send";
import { getLinkSecret } from "@/lib/delivery/link-secret";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Turns service warnings into user text. Logging failures are never hidden. */
function warningLines(warnings: string[], succeeded: boolean): string[] {
  return warnings.map((w) =>
    w.startsWith("Logging failed:")
      ? `${succeeded ? "The action succeeded but could not be logged" : "The failure could not be logged either"}: ${w.replace(/^Logging failed:\s*/, "")}`
      : w);
}

/** Owner sends an approved proposal (or retries a failed send). Role, status and versions are re-checked in the service. */
export async function sendProposal(formData: FormData) {
  const { user, role, email } = await requireSession();
  const id = String(formData.get("proposal_id") ?? "");
  if (!UUID_RE.test(id)) redirect("/proposals");

  let notice: string;
  let ok = false;
  try {
    const r = await sendToClient(
      { store: createDeliveryStore(), sendEmail, provider: currentProvider(), baseUrl: process.env.APP_BASE_URL ?? "", linkSecret: getLinkSecret() },
      { id: user.id, role, email }, id,
    );
    notice = [`Sent to ${r.to} via ${r.provider}.`, ...warningLines(r.warnings, true)].join("\n");
    ok = r.warnings.length === 0;
  } catch (err) {
    if (!(err instanceof DeliveryError)) console.error("[send] unexpected error:", err);
    const message = err instanceof Error ? err.message : String(err);
    notice = [`Failed at step "send": ${message}`, ...warningLines(err instanceof DeliveryError ? err.warnings : [], false)].join("\n");
  }
  redirect(`/proposals/${id}?notice=${encodeURIComponent(notice.slice(0, 1500))}${ok ? "&ok=1" : ""}`);
}
