import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { personLabel } from "@/lib/roles";

/** Display names for user ids (service role, because profiles are readable only by their owner). Call only after a role check. */
export async function profileNames(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return {};
  const { data } = await createAdminClient().from("profiles").select("id, full_name, email").in("id", unique);
  return Object.fromEntries((data ?? []).map((r) => [r.id as string, (r.full_name as string) || (r.email as string) || (r.id as string)]));
}

/** Emails for user ids (service role). Used by the log page to show who did each action; call only after a session check. */
export async function profileEmails(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return {};
  const { data } = await createAdminClient().from("profiles").select("id, email").in("id", unique);
  return Object.fromEntries((data ?? []).map((r) => [r.id as string, (r.email as string) || (r.id as string)]));
}

/** "Full name (email)" for user ids (service role). Call only after a session check. */
export async function profileLabels(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return {};
  const { data } = await createAdminClient().from("profiles").select("id, full_name, email").in("id", unique);
  return Object.fromEntries((data ?? []).map((r) => [r.id as string, personLabel(r.full_name as string, r.email as string)]));
}
