import { Suspense } from "react";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import clsx from "clsx";
import { requireSession } from "@/lib/session";
import { profileLabels } from "@/lib/approval/people";
import { canOpenAdmin } from "@/lib/roles";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Field";
import { JsonView } from "@/components/ui/JsonView";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/Table";
import { Tabs } from "@/components/ui/Tabs";
import {
  applyPlan, buildLogPlan, logHref, LOG_STEPS, parseLogParams, searchFilter, splitPage, utcSeconds, type LogFilters,
} from "@/lib/log/query";

type SP = Promise<Record<string, string | string[] | undefined>>;

const EVENT_COLS = "id, proposal_id, step, outcome, message, details, actor_id, created_at";
const ATTEMPT_COLS = "id, proposal_id, provider, to_email, subject, outcome, provider_message_id, error, idempotency_key, created_at";

type EventRow = { id: string; proposal_id: string; step: string; outcome: string; message: string | null; details: unknown; actor_id: string | null; created_at: string };
type AttemptRow = { id: string; proposal_id: string; provider: string; to_email: string; subject: string | null; outcome: string; provider_message_id: string | null; error: string | null; idempotency_key: string; created_at: string };

function Pager({ f, hasNext }: { f: LogFilters; hasNext: boolean }) {
  const cls = (on: boolean) => buttonClass("secondary", "sm", on ? "" : "pointer-events-none opacity-50");
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 text-sm">
      {f.page > 1 ? <Link href={logHref(f, { page: f.page - 1 })} className={cls(true)}>&larr; Previous</Link> : <span className={cls(false)} aria-disabled>&larr; Previous</span>}
      <span className="num text-slate-700">Page {f.page}</span>
      {hasNext ? <Link href={logHref(f, { page: f.page + 1 })} className={cls(true)}>Next &rarr;</Link> : <span className={cls(false)} aria-disabled>Next &rarr;</span>}
    </nav>
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const f = parseLogParams(await searchParams);
  // The signed-in user's own client: row-level security decides what is visible
  // (for an admin, all events). The page is technical detail, so it is admin only.
  const { supabase, role } = await requireSession();
  if (!canOpenAdmin(role)) {
    return <Alert tone="warning">The log is for admins only. Your proposal page has an Activity panel.</Alert>;
  }

  let matching: string[] | null = null;
  if (f.q) {
    const { data } = await supabase.from("proposals").select("id").or(searchFilter(f.q)).limit(200);
    matching = (data ?? []).map((r) => r.id as string);
  }
  const plan = buildLogPlan(f, matching, f.tab === "events");

  let rows: (EventRow | AttemptRow)[] = [];
  let hasNext = false;
  let loadError: string | null = null;
  if (!plan.empty) {
    const table = f.tab === "events" ? "proposal_events" : "send_attempts";
    const base = supabase.from(table).select(f.tab === "events" ? EVENT_COLS : ATTEMPT_COLS);
    const { data, error } = await applyPlan(base, plan);
    if (error) loadError = error.message;
    const page = splitPage((data ?? []) as unknown as (EventRow | AttemptRow)[]);
    rows = page.rows;
    hasNext = page.hasNext;
  }

  const proposalIds = [...new Set(rows.map((r) => r.proposal_id))];
  const { data: props } = proposalIds.length
    ? await supabase.from("proposals").select("id, client_name, company_name").in("id", proposalIds)
    : { data: [] };
  const label = new Map((props ?? []).map((p) => [p.id as string, `${p.client_name || "(no name)"} / ${p.company_name || "(no company)"}`]));
  const emails = f.tab === "events" ? await profileLabels((rows as EventRow[]).map((r) => r.actor_id ?? "")) : {};

  const who = (r: EventRow) => (r.actor_id ? emails[r.actor_id] ?? r.actor_id.slice(0, 8) : "public page");
  const proposalLink = (r: { proposal_id: string }) => (
    <Link href={`/proposals/${r.proposal_id}`} className="font-medium text-primary-700 hover:underline">{label.get(r.proposal_id) ?? r.proposal_id.slice(0, 8)}</Link>
  );
  const fail = (o: string) => o === "failure";
  const outcomeBadge = (o: string) => <Badge tone={fail(o) ? "danger" : "success"}>{o}</Badge>;

  return (
    <div className="space-y-4">
      <Tabs label="Log" tabs={(["events", "attempts"] as const).map((t) => ({
        href: logHref({ ...f, page: 1, step: t === "attempts" ? null : f.step }, { tab: t }),
        label: t === "events" ? "Events" : "Send attempts", active: f.tab === t,
      }))} />

      <Card className="p-3 sm:p-4">
        <form action="/log" method="get" className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
          <input type="hidden" name="tab" value={f.tab} />
          {f.proposalId && <input type="hidden" name="proposal" value={f.proposalId} />}
          <label className="block text-xs font-medium text-slate-700">Outcome
            <Select name="outcome" defaultValue={f.outcome} className="mt-1 lg:w-40">
              <option value="all">All</option>
              <option value="failure">Failures only</option>
            </Select>
          </label>
          {f.tab === "events" && (
            <label className="block text-xs font-medium text-slate-700">Step
              <Select name="step" defaultValue={f.step ?? ""} className="mt-1 lg:w-40">
                <option value="">All steps</option>
                {LOG_STEPS.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </label>
          )}
          <label className="block text-xs font-medium text-slate-700 lg:min-w-64">Client or company
            <Input name="q" defaultValue={f.q} maxLength={80} className="mt-1" />
          </label>
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
            <Button type="submit">Filter</Button>
            <Link href="/log" className={buttonClass("ghost")}>Clear</Link>
          </div>
        </form>
      </Card>
      {f.proposalId && (
        <p className="text-sm text-slate-700">
          Showing one proposal only (<Link href={`/proposals/${f.proposalId}`} className="font-medium text-primary-700 underline">open it</Link>,{" "}
          <Link href={logHref({ ...f, page: 1 }, { proposalId: null })} className="font-medium text-primary-700 underline">show all</Link>).
        </p>
      )}

      {loadError && <Alert tone="error" title="Could not load the log">{loadError}</Alert>}
      {!loadError && rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="Nothing matches these filters" />
      ) : f.tab === "events" ? (
        <>
          <TableWrap className="hidden max-h-[70vh] overflow-y-auto md:block">
            <Table>
              <THead><tr><TH>Time (UTC)</TH><TH>Proposal</TH><TH>Who</TH><TH>Step</TH><TH>Outcome</TH><TH>Message</TH></tr></THead>
              <tbody>
                {(rows as EventRow[]).map((r) => (
                  <TR key={r.id} className={clsx(fail(r.outcome) && "bg-danger-50/70 hover:bg-danger-50")}>
                    <TD className="num whitespace-nowrap text-slate-700">{utcSeconds(r.created_at)}</TD>
                    <TD>{proposalLink(r)}</TD>
                    <TD className="break-all">{who(r)}</TD>
                    <TD>{r.step}</TD>
                    <TD>{outcomeBadge(r.outcome)}</TD>
                    <TD className="min-w-64">
                      <details className="group">
                        <summary className="cursor-pointer break-words marker:text-slate-400">{r.message || "(no message)"}</summary>
                        <div className="mt-2"><JsonView value={r.details ?? "No details."} /></div>
                      </details>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <ul className="space-y-3 md:hidden">
            {(rows as EventRow[]).map((r) => (
              <li key={r.id}>
                <Card className={clsx("space-y-2 p-3.5", fail(r.outcome) && "border-danger-200 bg-danger-50/70")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="num text-xs text-slate-600">{utcSeconds(r.created_at)}</span>
                    {outcomeBadge(r.outcome)}
                  </div>
                  <p className="text-sm"><strong>{r.step}</strong> &middot; {proposalLink(r)}</p>
                  <p className="break-all text-xs text-slate-600">{who(r)}</p>
                  <details>
                    <summary className="cursor-pointer break-words text-sm text-slate-900">{r.message || "(no message)"}</summary>
                    <div className="mt-2"><JsonView value={r.details ?? "No details."} /></div>
                  </details>
                </Card>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <TableWrap className="hidden max-h-[70vh] overflow-y-auto md:block">
            <Table>
              <THead><tr><TH>Time (UTC)</TH><TH>Proposal</TH><TH>Provider</TH><TH>To</TH><TH>Outcome</TH><TH>Idempotency key</TH><TH>Message id</TH><TH>Error</TH></tr></THead>
              <tbody>
                {(rows as AttemptRow[]).map((r) => (
                  <TR key={r.id} className={clsx(fail(r.outcome) && "bg-danger-50/70 hover:bg-danger-50")}>
                    <TD className="num whitespace-nowrap text-slate-700">{utcSeconds(r.created_at)}</TD>
                    <TD>{proposalLink(r)}</TD>
                    <TD>{r.provider}</TD>
                    <TD className="break-all">{r.to_email}</TD>
                    <TD>{outcomeBadge(r.outcome)}</TD>
                    <TD className="break-all font-mono text-xs">{r.idempotency_key}</TD>
                    <TD className="break-all font-mono text-xs">{r.provider_message_id ?? ""}</TD>
                    <TD className="min-w-48 break-words">{r.error ?? ""}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <ul className="space-y-3 md:hidden">
            {(rows as AttemptRow[]).map((r) => (
              <li key={r.id}>
                <Card className={clsx("space-y-1.5 p-3.5 text-sm", fail(r.outcome) && "border-danger-200 bg-danger-50/70")}>
                  <div className="flex items-center justify-between gap-2"><span className="num text-xs text-slate-600">{utcSeconds(r.created_at)}</span>{outcomeBadge(r.outcome)}</div>
                  <p>{proposalLink(r)} &middot; {r.provider}</p>
                  <p className="break-all text-xs text-slate-600">To {r.to_email}</p>
                  <p className="break-all font-mono text-xs text-slate-600">{r.idempotency_key}</p>
                  {r.provider_message_id && <p className="break-all font-mono text-xs text-slate-600">{r.provider_message_id}</p>}
                  {r.error && <p className="break-words text-danger-700">{r.error}</p>}
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
      <Pager f={f} hasNext={hasNext} />
    </div>
  );
}

export default function LogPage(props: { searchParams: SP }) {
  return (
    <main className="space-y-5">
      <PageHeader title="Log" description="Every step recorded on every proposal. Admins only." />
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
