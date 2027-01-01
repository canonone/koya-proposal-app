import { createClient } from "@/lib/supabase/server";
import { navLinks } from "@/lib/nav";
import { isManager } from "@/lib/roles";
import { SidebarBody } from "./SidebarBody";

/** Server part of the shell: who is signed in, their role-based links and the pending-approvals count. */
export async function ShellNav() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  const role = (profile?.role as string | undefined) ?? null;

  let pending = 0;
  if (isManager(role)) {
    // RLS: a manager sees all proposals.
    const { count } = await supabase.from("proposals").select("id", { count: "exact", head: true }).eq("status", "pending_approval");
    pending = count ?? 0;
  }
  const email = user.email ?? "";
  return <SidebarBody links={navLinks(role, pending)} user={{ name: (profile?.full_name as string | undefined) || email, email, role }} />;
}
