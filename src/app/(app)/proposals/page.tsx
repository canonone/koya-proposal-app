import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { profileLabels } from "@/lib/approval/people";
import { canSeeAllProposals } from "@/lib/roles";
import { StatusBadge } from "@/components/StatusBadge";
import { signOut } from "@/app/(bare)/login/actions";

async function Content() {
  const { supabase, email, role } = await requireSession();
  // RLS decides what is returned: own proposals for a salesperson, all for a manager (an admin also reads all, read-only).
  const { data: proposals, error } = await supabase
    .from("proposals").select("id, client_name, company_name, status, created_at, created_by")
    .order("created_at", { ascending: false });

  // Managers and admins see everyone's proposals, so they get an Owner column ("Full name (email)").
  const showOwner = canSeeAllProposals(role);
  const owners = showOwner ? await profileLabels((proposals ?? []).map((p) => p.created_by as string)) : {};

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-gray-200 bg-white p-3 text-sm text-gray-700">
        <span>Signed in as <strong>{email}</strong> &middot; Role: <strong>{role ?? "unknown (no profile row)"}</strong></span>
        <form action={signOut}>
          <button type="submit" className="rounded border border-gray-300 px-3 py-1.5 text-gray-900">Sign out</button>
        </form>
      </div>

      {role === "salesperson" && (
        <Link href="/proposals/new" className="inline-block rounded bg-gray-900 px-4 py-2 text-white">New proposal</Link>
      )}
      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Could not load proposals: {error.message}
        </p>
      )}
      {!error && (proposals ?? []).length === 0 ? (
        <p className="rounded border border-dashed border-gray-300 p-6 text-center text-gray-600">
          No proposals yet.{role === "salesperson" ? " Click “New proposal” to create your first one." : ""}
        </p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300 text-gray-700">
              <th className="py-2">Client</th><th>Company</th>{showOwner && <th>Owner</th>}<th>Status</th><th>Created</th>
            </tr>
          </thead>
          <tbody>
            {(proposals ?? []).map((p) => (
              <tr key={p.id} className="border-b border-gray-200 text-gray-900">
                <td className="py-2"><Link href={`/proposals/${p.id}`} className="underline">{p.client_name || "(no name)"}</Link></td>
                <td>{p.company_name}</td>
                {showOwner && <td className="break-all pr-2">{owners[p.created_by as string] ?? "(unknown)"}</td>}
                <td><StatusBadge status={p.status} /></td>
                <td>{String(p.created_at).slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export default function ProposalsPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Proposals</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Content />
      </Suspense>
    </main>
  );
}
