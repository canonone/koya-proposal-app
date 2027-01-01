"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { callClaude } from "@/lib/generation/claude";
import { createSupabaseStore } from "@/lib/sections/store";
import { SectionError, updateIntake } from "@/lib/sections/service";
import { validateIntake } from "@/lib/validation/intake";
import type { CreateState } from "../../new/actions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves edited intake fields. Owner only, while draft or changes_requested (approved resets to draft). */
export async function updateIntakeAction(_prev: CreateState, formData: FormData): Promise<CreateState> {
  const { user, role } = await requireSession();
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  const id = raw.proposal_id ?? "";
  if (!UUID_RE.test(id)) redirect("/proposals");
  const keep = validateIntake(raw); // only to echo the typed values back on an error

  let notice: string;
  try {
    const r = await updateIntake({ store: createSupabaseStore(), callModel: callClaude }, { id: user.id, role }, id, raw);
    if (!r.ok) return { values: r.values, fieldErrors: r.fieldErrors, missingOptional: keep.missingOptional };
    notice = r.changed.length === 0
      ? "No changes to save."
      : r.sectionsExist
        ? "Intake saved. Intake changed after generation; regenerate sections to apply it."
        : "Intake saved.";
    if (r.warnings.length) notice += `\n${r.warnings.join("\n")}`;
  } catch (err) {
    if (err instanceof SectionError) {
      return { values: keep.values, error: { step: "intake", message: err.message } };
    }
    console.error("[intake] unexpected error:", err);
    return { values: keep.values, error: { step: "intake", message: err instanceof Error ? err.message : String(err) } };
  }
  redirect(`/proposals/${id}?notice=${encodeURIComponent(notice)}&ok=1`);
}
