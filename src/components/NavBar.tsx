import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { navLinks } from "@/lib/nav";
import { isManager } from "@/lib/roles";

/** Top navigation. Renders nothing when signed out. The links depend on the role (see src/lib/nav.ts). */
export async function NavBar() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const role = profile?.role as string | undefined;

  let pending = 0;
  if (isManager(role)) {
    // RLS: a manager sees all proposals.
    const { count } = await supabase.from("proposals").select("id", { count: "exact", head: true }).eq("status", "pending_approval");
    pending = count ?? 0;
  }
  return (
    <nav aria-label="Main" className="border-b border-gray-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-5xl items-center gap-5 px-8 py-2 text-sm">
        {navLinks(role, pending).map((l) => (
          <Link key={l.href} href={l.href} className="font-medium text-gray-900">
            {l.label}
            {l.badge ? <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900" aria-label={`${l.badge} pending`}>{l.badge}</span> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
