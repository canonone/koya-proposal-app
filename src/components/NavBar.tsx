import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

/** Top navigation. Renders nothing when signed out. Approvers also see the pending count. */
export async function NavBar() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const isApprover = profile?.role === "approver";

  let pending = 0;
  if (isApprover) {
    // RLS: an approver sees all proposals.
    const { count } = await supabase.from("proposals").select("id", { count: "exact", head: true }).eq("status", "pending_approval");
    pending = count ?? 0;
  }
  return (
    <nav aria-label="Main" className="border-b border-gray-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-5xl items-center gap-5 px-8 py-2 text-sm">
        <Link href="/proposals" className="font-medium text-gray-900">Proposals</Link>
        {isApprover && (
          <Link href="/approvals" className="font-medium text-gray-900">
            Approvals
            {pending > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900" aria-label={`${pending} pending`}>{pending}</span>}
          </Link>
        )}
        <Link href="/log" className="font-medium text-gray-900">Log</Link>
      </div>
    </nav>
  );
}
