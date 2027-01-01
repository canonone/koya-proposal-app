"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { adminDeps } from "@/lib/admin/store";
import { AdminError, changeUserRole, createUserAccount, resetUserPassword } from "@/lib/admin/users";

export type UserActionState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  ok?: string;
  warnings?: string[];
  /** The temporary password, returned once so the admin can pass it on. Never stored or logged. */
  shownPassword?: string;
  values?: { email: string; fullName: string; role: string };
};

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

/** The service checks the role itself; this only turns the result into page state. */
async function run(fn: () => Promise<{ ok: string; warnings: string[] }>): Promise<Pick<UserActionState, "error" | "fieldErrors" | "ok" | "warnings">> {
  try {
    const r = await fn();
    revalidatePath("/admin/users");
    return { ok: r.ok, warnings: r.warnings };
  } catch (e) {
    if (e instanceof AdminError) return { error: e.message, fieldErrors: e.fieldErrors, warnings: e.warnings };
    console.error(JSON.stringify({ level: "error", event: "admin_action_failed", message: e instanceof Error ? e.name : "unknown" }));
    return { error: `Unexpected error: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export async function createUser(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const { user, role, email } = await requireSession();
  const input = { email: str(formData, "email"), fullName: str(formData, "full_name"), role: str(formData, "role"), password: str(formData, "password") };
  const values = { email: input.email, fullName: input.fullName, role: input.role };
  const r = await run(async () => {
    const c = await createUserAccount(adminDeps(), { id: user.id, role, email }, input);
    return { ok: `Created ${c.email}. Share the temporary password below; it is shown only once.`, warnings: c.warnings };
  });
  return r.ok ? { ...r, shownPassword: input.password } : { ...r, values };
}

export async function updateRole(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const { user, role, email } = await requireSession();
  return run(async () => {
    const c = await changeUserRole(adminDeps(), { id: user.id, role, email }, str(formData, "user_id"), str(formData, "role"));
    return { ok: `${c.email} is now ${c.role}.`, warnings: c.warnings };
  });
}

export async function resetPassword(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const { user, role, email } = await requireSession();
  const password = str(formData, "password");
  const r = await run(async () => {
    const c = await resetUserPassword(adminDeps(), { id: user.id, role, email }, str(formData, "user_id"), password);
    return { ok: `Password reset for ${c.email}. Share the temporary password below; it is shown only once.`, warnings: c.warnings };
  });
  return r.ok ? { ...r, shownPassword: password } : r;
}
