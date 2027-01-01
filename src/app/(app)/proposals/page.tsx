import { Suspense } from "react";
import Link from "next/link";
import { FileText, Plus, Search } from "lucide-react";
import clsx from "clsx";
import { requireSession } from "@/lib/session";
import { profileLabels } from "@/lib/approval/people";
import { canSeeAllProposals } from "@/lib/roles";
import { LIST_STATUSES, listHref, listSearchFilter, parseListParams } from "@/lib/proposals-filter";
import { Alert } from "@/components/ui/Alert";
import { StatusBadge, statusLabel } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/Table";

type SP = Promise<Record<string, string | string[] | undefined>>;

async function Content({ searchParams }: { searchParams: SP }) {
  const filters = parseListParams(await searchParams);
  const { supabase, role } = await requireSession();
  // RLS decides what is returned: own proposals for a salesperson, all for a manager (an admin also reads all, read-only).
  let query = supabase.from("proposals").select("id, client_name, company_name, status, created_at, created_by").order("created_at", { ascending: false });
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.q) query = query.or(listSearchFilter(filters.q));
  const { data: proposals, error } = await query;

  // Managers and admins see everyone's proposals, so they get an Owner column ("Full name (email)").
  const showOwner = canSeeAllProposals(role);
  const owners = showOwner ? await profileLabels((proposals ?? []).map((p) => p.created_by as string)) : {};
  const rows = proposals ?? [];
  const filtered = !!(filters.q || filters.status);
  const chip = (active: boolean) => clsx("inline-flex min-h-9 items-center whitespace-nowrap rounded-full border px-3 text-sm font-medium",
    active ? "border-primary-600 bg-primary-50 text-primary-700" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50");

  return (
    <>
      <div className="space-y-3">
        <form action="/proposals" method="get" role="search" className="flex gap-2">
          {filters.status && <input type="hidden" name="status" value={filters.status} />}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
            <Input name="q" type="search" defaultValue={filters.q} maxLength={80} placeholder="Search client or company" aria-label="Search client or company" className="pl-9" />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>
        <nav aria-label="Filter by status" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Link href={listHref(filters, { status: null })} className={chip(!filters.status)} aria-current={!filters.status ? "true" : undefined}>All</Link>
          {LIST_STATUSES.map((s) => (
            <Link key={s} href={listHref(filters, { status: s })} className={chip(filters.status === s)} aria-current={filters.status === s ? "true" : undefined}>{statusLabel(s)}</Link>
          ))}
        </nav>
      </div>

      {error && <Alert tone="error" title="Could not load proposals">{error.message}</Alert>}
      {!error && rows.length === 0 ? (
        <EmptyState icon={FileText} title={filtered ? "No proposals match" : "No proposals yet"}
          action={role === "salesperson" && !filtered ? <Link href="/proposals/new" className={buttonClass("primary")}><Plus className="size-4" aria-hidden />New proposal</Link> : filtered ? <Link href="/proposals" className={buttonClass("secondary")}>Clear filters</Link> : undefined}>
          {filtered ? "Try a different search or status." : role === "salesperson" ? "Click “New proposal” to create your first one." : "Proposals will appear here once salespeople create them."}
        </EmptyState>
      ) : !error && (
        <>
          {/* Desktop and tablet: table. */}
          <TableWrap className="hidden md:block">
            <Table>
              <THead><tr><TH>Client</TH><TH>Company</TH>{showOwner && <TH>Owner</TH>}<TH>Status</TH><TH>Created</TH></tr></THead>
              <tbody>
                {rows.map((p) => (
                  <TR key={p.id}>
                    <TD><Link href={`/proposals/${p.id}`} className="font-medium text-primary-700 hover:underline">{p.client_name || "(no name)"}</Link></TD>
                    <TD>{p.company_name}</TD>
                    {showOwner && <TD className="break-all">{owners[p.created_by as string] ?? "(unknown)"}</TD>}
                    <TD><StatusBadge status={p.status} /></TD>
                    <TD className="num whitespace-nowrap text-slate-600">{String(p.created_at).slice(0, 10)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          {/* Phones: stacked cards. */}
          <ul className="space-y-3 md:hidden">
            {rows.map((p) => (
              <li key={p.id}>
                <Card className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/proposals/${p.id}`} className="block truncate font-medium text-primary-700">{p.client_name || "(no name)"}</Link>
                      <p className="truncate text-sm text-slate-700">{p.company_name}</p>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    <span className="num">{String(p.created_at).slice(0, 10)}</span>
                    {showOwner && <> &middot; {owners[p.created_by as string] ?? "(unknown)"}</>}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

async function Actions() {
  const { role } = await requireSession();
  if (role !== "salesperson") return null;
  return <Link href="/proposals/new" className={buttonClass("primary")}><Plus className="size-4" aria-hidden />New proposal</Link>;
}

export default function ProposalsPage(props: { searchParams: SP }) {
  return (
    <main className="space-y-5">
      <PageHeader title="Proposals" description="Every proposal you can see, newest first."
        actions={<Suspense fallback={null}><Actions /></Suspense>} />
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-11" /><Skeleton className="h-64" /></div>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
