import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "salesperson" | "approver";

/** Verified session on the server. Redirects to /login when signed out. */
export async function requireSession() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase
    .from("profiles").select("full_name, role").eq("id", user.id).single();
  return {
    supabase,
    user,
    email: user.email ?? "",
    fullName: (profile?.full_name as string | undefined) ?? user.email ?? "",
    role: (profile?.role as Role | undefined) ?? null,
  };
}
