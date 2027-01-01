import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { profileNames } from "@/lib/approval/people";

async function Content({ searchParams }: { searchParams: Promise<{ notice?: string; ok?: string }> }) {
  const { notice, ok } = await searchParams;
  const { supabase, role } = await requireSession();
  if (role !== "approver") {
    return <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">Only approvers can see the approval queue.</p>;
  }

  // RLS: an approver sees every proposal.
  const { data: pending, error } = await supabase
    .from("proposals").select("id, client_name, company_name, salesperson_name, created_by, approval_round")
    .eq("status", "pending_approval");
  const rows = pending ?? [];
  const ids = rows.map((r) => r.id as string);
  const { data: submits } = ids.length
    ? await supabase.from("proposal_events").select("proposal_id, created_at")
        .in("proposal_id", ids).eq("step", "submit").eq("outcome", "success").order("created_at", { ascending: false })
    : { data: [] };
  const submittedAt = new Map<string, string>();
  for (const e of submits ?? []) if (!submittedAt.has(e.proposal_id as string)) submittedAt.set(e.proposal_id as string, e.created_at as string);
  const names = await profileNames(rows.map((r) => r.created_by as string));
  const sorted = [...rows].sort((a, b) => (submittedAt.get(a.id as string) ?? "").localeCompare(submittedAt.get(b.id as string) ?? ""));

  return (
    <>
      {notice && (
        <div role="status" className={`whitespace-pre-line rounded border p-3 text-sm ${ok ? "border-green-200 bg-green-50 text-green-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {notice}
        </div>
      )}
      {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">Could not load the queue: {error.message}</p>}
      {!error && sorted.length === 0 ? (
        <p className="rounded border border-dashed border-gray-300 p-6 text-center text-gray-600">No proposals are waiting for approval.</p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300 text-gray-700">
              <th className="py-2">Client</th><th>Company</th><th>Salesperson</th><th>Submitted</th><th />
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const at = submittedAt.get(r.id as string);
              return (
                <tr key={r.id as string} className="border-b border-gray-200 text-gray-900">
                  <td className="py-2">{(r.client_name as string) || "(no name)"}</td>
                  <td>{r.company_name as string}</td>
                  <td>{names[r.created_by as string] ?? (r.salesperson_name as string)}</td>
                  <td>{at ? `${at.replace("T", " ").slice(0, 16)} UTC` : "unknown"}</td>
                  <td><Link href={`/approvals/${r.id}`} className="underline">Review</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

export default function ApprovalsPage(props: { searchParams: Promise<{ notice?: string; ok?: string }> }) {
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Approvals</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
