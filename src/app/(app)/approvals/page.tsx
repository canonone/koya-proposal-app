import { Suspense } from "react";
import Link from "next/link";
import { CheckSquare } from "lucide-react";
import { requireSession } from "@/lib/session";
import { profileNames } from "@/lib/approval/people";
import { Alert } from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/Table";

async function Content({ searchParams }: { searchParams: Promise<{ notice?: string; ok?: string }> }) {
  const { notice, ok } = await searchParams;
  const { supabase, role } = await requireSession();
  if (role !== "manager") {
    return <Alert tone="warning">Only managers can see the approval queue.</Alert>;
  }

  // RLS: a manager sees every proposal.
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
  const submittedLabel = (id: string) => { const at = submittedAt.get(id); return at ? `${at.replace("T", " ").slice(0, 16)} UTC` : "unknown"; };

  return (
    <>
      {notice && <Alert tone={ok ? "success" : "warning"}>{notice}</Alert>}
      {error && <Alert tone="error" title="Could not load the queue">{error.message}</Alert>}
      {!error && sorted.length === 0 ? (
        <EmptyState icon={CheckSquare} title="All caught up">No proposals are waiting for approval.</EmptyState>
      ) : (
        <>
          <TableWrap className="hidden md:block">
            <Table>
              <THead><tr><TH>Client</TH><TH>Company</TH><TH>Salesperson</TH><TH>Submitted</TH><TH><span className="sr-only">Action</span></TH></tr></THead>
              <tbody>
                {sorted.map((r) => (
                  <TR key={r.id as string}>
                    <TD className="font-medium">{(r.client_name as string) || "(no name)"}</TD>
                    <TD>{r.company_name as string}</TD>
                    <TD>{names[r.created_by as string] ?? (r.salesperson_name as string)}</TD>
                    <TD className="num whitespace-nowrap text-slate-600">{submittedLabel(r.id as string)}</TD>
                    <TD className="text-right"><Link href={`/approvals/${r.id}`} className={buttonClass("secondary", "sm")}>Review</Link></TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <ul className="space-y-3 md:hidden">
            {sorted.map((r) => (
              <li key={r.id as string}>
                <Card className="space-y-3 p-4">
                  <div>
                    <p className="font-medium text-slate-900">{(r.client_name as string) || "(no name)"}</p>
                    <p className="text-sm text-slate-700">{r.company_name as string}</p>
                    <p className="mt-1 text-xs text-slate-600">{names[r.created_by as string] ?? (r.salesperson_name as string)} &middot; <span className="num">{submittedLabel(r.id as string)}</span></p>
                  </div>
                  <Link href={`/approvals/${r.id}`} className={buttonClass("primary", "md", "w-full")}>Review</Link>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export default function ApprovalsPage(props: { searchParams: Promise<{ notice?: string; ok?: string }> }) {
  return (
    <main className="space-y-5">
      <PageHeader title="Approvals" description="Proposals waiting for a manager's decision, oldest first." />
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-12" /><Skeleton className="h-48" /></div>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
