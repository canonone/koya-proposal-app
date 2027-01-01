"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { validateNewPassword } from "@/lib/auth/password";
import { RECOVERY_COOKIE } from "@/lib/auth/reset";

export type ResetState = { error?: string };

export async function resetPassword(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const invalid = validateNewPassword(password, confirm);
  if (invalid) return { error: invalid };

  const jar = await cookies();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !jar.get(RECOVERY_COOKIE)) redirect("/forgot-password?notice=invalid_link");

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: `Could not update the password: ${error.message}` };

  jar.delete(RECOVERY_COOKIE);
  await supabase.auth.signOut();
  redirect("/login?notice=password_updated");
}
