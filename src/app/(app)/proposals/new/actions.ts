"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/events";
import { addMaterials } from "@/lib/materials";
import { validateIntake, type IntakeKey } from "@/lib/validation/intake";
import { selectedFiles, validateFileCount, validateSubmitTotal } from "@/lib/validation/files";

export type CreateState = {
  values?: Record<string, string>;
  pasted?: string;
  fieldErrors?: Partial<Record<IntakeKey, string>>;
  missingOptional?: string[];
  error?: { step: string; message: string };
};

export async function createProposal(_prev: CreateState, formData: FormData): Promise<CreateState> {
  const { user, role } = await requireSession();
  const raw = Object.fromEntries(
    [...formData.entries()].filter(([, v]) => typeof v === "string"),
  ) as Record<string, string>;
  const pasted = typeof raw.pasted_text === "string" ? raw.pasted_text : "";
  const files = selectedFiles(formData.getAll("files"));

  const result = validateIntake(raw);
  const base = { values: result.values, pasted, missingOptional: result.missingOptional };

  if (role !== "salesperson") {
    return { ...base, error: { step: "intake", message: "Only salespeople can create proposals." } };
  }
  const countMsg = validateFileCount(0, files.length) ?? validateSubmitTotal(files);
  if (!result.ok || countMsg) {
    return {
      ...base,
      fieldErrors: result.errors,
      error: countMsg ? { step: "material", message: countMsg } : undefined,
    };
  }

  let proposalId: string;
  try {
    const { data, error } = await createAdminClient()
      .from("proposals")
      .insert({ ...result.values, date_of_call: result.values.date_of_call, created_by: user.id, status: "draft" })
      .select("id").single();
    if (error) throw new Error(error.message);
    proposalId = data.id;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // No proposal id exists yet, so there is nothing to attach an event to: write the server log.
    console.error(`[intake] failed to save proposal for ${user.id}: ${message}`);
    return { ...base, error: { step: "intake", message: `Could not save the proposal: ${message}` } };
  }

  const notices: string[] = [];
  const logErr = await logEvent({
    proposalId, actorId: user.id, step: "intake", outcome: "success",
    message: "Proposal created", details: { missing_optional: result.missingOptional },
  });
  if (logErr) notices.push(logErr);

  try {
    const mat = await addMaterials({ proposalId, actorId: user.id, pasted, files });
    notices.push(...mat.errors);
  } catch (err) {
    // The proposal already exists, so go to it with the reason instead of failing the whole request.
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "add_material_failed", proposalId, message }));
    notices.push(`Failed at step "material": ${message}. The proposal was saved; add the material again from its page.`);
  }

  redirect(`/proposals/${proposalId}${notices.length ? `?notice=${encodeURIComponent(notices.join("\n").slice(0, 1500))}` : ""}`);
}
