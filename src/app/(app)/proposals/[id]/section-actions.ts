"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { callClaude } from "@/lib/generation/claude";
import { createSupabaseStore } from "@/lib/sections/store";
import {
  dismissFinding, makeVersionCurrent, regenerateSection, saveManualEdit, SectionError,
  type Actor, type Deps,
} from "@/lib/sections/service";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/**
 * Runs one section operation for the signed-in user, then returns to the proposal page with a
 * message. Role and status are re-checked inside the service, never trusted from the browser.
 */
async function handle(
  formData: FormData,
  okMessage: string,
  fn: (deps: Deps, actor: Actor, proposalId: string) => Promise<{ warnings: string[] }>,
) {
  const { user, role } = await requireSession();
  const id = str(formData, "proposal_id");
  if (!UUID_RE.test(id)) redirect("/proposals");
  const anchor = /^[a-z_]+$/.test(str(formData, "section_key") || str(formData, "section")) ? `#section-${str(formData, "section_key") || str(formData, "section")}` : "";

  let notice: string;
  let ok = false;
  try {
    const r = await fn({ store: createSupabaseStore(), callModel: callClaude }, { id: user.id, role }, id);
    notice = [okMessage, ...r.warnings].join("\n");
    ok = r.warnings.length === 0;
  } catch (err) {
    if (err instanceof SectionError) {
      notice = err.code === "failed" ? `Failed at step "${err.step}": ${err.message}` : err.message;
    } else {
      console.error("[sections] unexpected error:", err);
      notice = `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  redirect(`/proposals/${id}?notice=${encodeURIComponent(notice.slice(0, 1500))}${ok ? "&ok=1" : ""}${anchor}`);
}

export async function saveSectionEdit(formData: FormData) {
  await handle(formData, "Saved as a new version.", (d, a, id) => saveManualEdit(d, a, id, str(formData, "section_key"), str(formData, "content")));
}

export async function regenerateSectionAction(formData: FormData) {
  await handle(formData, "Regenerated as a new version. The other sections were not changed.",
    (d, a, id) => regenerateSection(d, a, id, str(formData, "section_key"), str(formData, "instruction")));
}

export async function restoreSectionVersion(formData: FormData) {
  await handle(formData, "That version is now the current one.",
    (d, a, id) => makeVersionCurrent(d, a, id, str(formData, "section_key"), Number(str(formData, "version"))));
}

export async function dismissFindingAction(formData: FormData) {
  await handle(formData, "Dismissed.", (d, a, id) =>
    dismissFinding(d, a, id, { section: str(formData, "section"), type: str(formData, "type"), key: str(formData, "key") }, str(formData, "reason")));
}
