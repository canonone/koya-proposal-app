"use server";

import { requireSession } from "@/lib/session";
import { validateNewPassword } from "@/lib/auth/password";

export type AccountState = { error?: string; ok?: string };

export async function changePassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const { supabase } = await requireSession();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const invalid = validateNewPassword(password, confirm);
  if (invalid) return { error: invalid };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: `Could not change the password: ${error.message}` };
  return { ok: "Password changed." };
}
