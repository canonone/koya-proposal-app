import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { canOpenAdmin, personLabel } from "@/lib/roles";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/Table";
import { aggregateUsage, byModel, parseRange, type UsageEvent, type UsageRow } from "@/lib/usage";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const nowUtc = () => new Date(); // module level: components must not call Date.now() directly

function Stat({ label, value, tone }: { label: string; value: number; tone?: "danger" | "warning" }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-slate-600">{label}</p>
      <p className={`num mt-1 text-2xl font-semibold tracking-tight ${tone === "danger" && value > 0 ? "text-danger-700" : tone === "warning" && value > 0 ? "text-warning-800" : "text-slate-900"}`}>{value.toLocaleString("en-US")}</p>
    </Card>
  );
}

function UsageTable({ title, rows }: { title: string; rows: UsageRow[] }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? <EmptyState title="No calls in this range" /> : (
        <TableWrap>
          <Table>
            <THead><tr><TH>Name</TH><TH className="text-right">Calls</TH><TH className="text-right">Input tokens</TH><TH className="text-right">Output tokens</TH><TH className="text-right">Fallbacks</TH><TH className="text-right">Failures</TH></tr></THead>
            <tbody>
              {rows.map((r) => (
                <TR key={r.key}>
                  <TD className="break-all font-medium">{r.key}</TD>
                  <TD className="num text-right">{r.calls}</TD>
                  <TD className="num text-right">{r.inputTokens.toLocaleString("en-US")}</TD>
                  <TD className="num text-right">{r.outputTokens.toLocaleString("en-US")}</TD>
                  <TD className="num text-right">{r.fallbacks}</TD>
                  <TD className={`num text-right ${r.failures > 0 ? "font-semibold text-danger-700" : ""}`}>{r.failures}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </section>
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const { role } = await requireSession();
  if (!canOpenAdmin(role)) {
    return <Alert tone="warning">Usage is for admins only.</Alert>;
  }
  const sp = await searchParams;
  const range = parseRange({ from: one(sp.from), to: one(sp.to) }, nowUtc());
  const db = createAdminClient();
  const { data, error } = await db.from("proposal_events")
    .select("step, outcome, actor_id, created_at, details")
    .in("step", ["generate", "regenerate"]).gte("created_at", range.fromIso).lt("created_at", range.toExclusiveIso)
    .order("created_at", { ascending: false }).limit(5000);
  const events = (data ?? []) as UsageEvent[];
  const { data: people } = await db.from("profiles").select("id, email, full_name");
  const names = new Map((people ?? []).map((p) => [p.id as string, personLabel(p.full_name as string, p.email as string)]));

  const byModelRows = aggregateUsage(events, byModel);
  const total = byModelRows.reduce((t, r) => ({ calls: t.calls + r.calls, inTok: t.inTok + r.inputTokens, outTok: t.outTok + r.outputTokens, fb: t.fb + r.fallbacks, fail: t.fail + r.failures }), { calls: 0, inTok: 0, outTok: 0, fb: 0, fail: 0 });

  return (
    <>
      <Card className="p-3 sm:p-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-medium text-slate-700">From <Input type="date" name="from" defaultValue={range.from} className="mt-1" /></label>
          <label className="block text-xs font-medium text-slate-700">To <Input type="date" name="to" defaultValue={range.to} className="mt-1" /></label>
          <Button type="submit">Apply</Button>
        </form>
      </Card>
      {error && <Alert tone="error" title="Could not load usage">{error.message}</Alert>}
      {events.length >= 5000 && <Alert tone="warning">Showing the newest 5,000 events only; narrow the date range.</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Calls" value={total.calls} />
        <Stat label="Input tokens" value={total.inTok} />
        <Stat label="Output tokens" value={total.outTok} />
        <Stat label="Fallbacks" value={total.fb} tone="warning" />
        <Stat label="Failures" value={total.fail} tone="danger" />
      </div>
      <UsageTable title="By model" rows={byModelRows} />
      <UsageTable title="By person" rows={aggregateUsage(events, (e) => (e.actor_id ? names.get(e.actor_id) ?? e.actor_id.slice(0, 8) : "(unknown)"))} />
    </>
  );
}

export default function UsagePage(props: { searchParams: SP }) {
  return (
    <main className="space-y-5">
      <PageHeader title="Usage" description="Claude calls from generate and regenerate events (UTC dates)." />
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-48" /></div>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
