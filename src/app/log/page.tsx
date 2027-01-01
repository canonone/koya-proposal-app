import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { profileLabels } from "@/lib/approval/people";
import { canOpenAdmin } from "@/lib/roles";
import {
  applyPlan, buildLogPlan, logHref, LOG_STEPS, parseLogParams, searchFilter, splitPage, utcSeconds, type LogFilters,
} from "@/lib/log/query";

type SP = Promise<Record<string, string | string[] | undefined>>;

const EVENT_COLS = "id, proposal_id, step, outcome, message, details, actor_id, created_at";
const ATTEMPT_COLS = "id, proposal_id, provider, to_email, subject, outcome, provider_message_id, error, idempotency_key, created_at";
const selectCls = "rounded border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900";

type EventRow = { id: string; proposal_id: string; step: string; outcome: string; message: string | null; details: unknown; actor_id: string | null; created_at: string };
type AttemptRow = { id: string; proposal_id: string; provider: string; to_email: string; subject: string | null; outcome: string; provider_message_id: string | null; error: string | null; idempotency_key: string; created_at: string };

function Pager({ f, hasNext }: { f: LogFilters; hasNext: boolean }) {
  return (
    <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
      {f.page > 1 ? <Link href={logHref(f, { page: f.page - 1 })} className="underline">&larr; Previous</Link> : <span className="text-gray-400">&larr; Previous</span>}
      <span className="text-gray-700">Page {f.page}</span>
      {hasNext ? <Link href={logHref(f, { page: f.page + 1 })} className="underline">Next &rarr;</Link> : <span className="text-gray-400">Next &rarr;</span>}
    </nav>
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const f = parseLogParams(await searchParams);
  // The signed-in user's own client: row-level security decides what is visible
  // (for an admin, all events). The page is technical detail, so it is admin only.
  const { supabase, role } = await requireSession();
  if (!canOpenAdmin(role)) {
    return <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">The log is for admins only. Your proposal page has an Activity panel.</p>;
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

  return (
    <div className="space-y-4">
      <div className="flex gap-4 border-b border-gray-200 text-sm">
        {(["events", "attempts"] as const).map((t) => (
          <Link key={t} href={logHref({ ...f, page: 1, step: t === "attempts" ? null : f.step }, { tab: t })}
            className={`-mb-px border-b-2 px-1 py-2 ${f.tab === t ? "border-gray-900 font-medium text-gray-900" : "border-transparent text-gray-600"}`}>
            {t === "events" ? "Events" : "Send attempts"}
          </Link>
        ))}
      </div>

      <form action="/log" method="get" className="flex flex-wrap items-end gap-3 rounded border border-gray-200 bg-white p-3 text-sm">
        <input type="hidden" name="tab" value={f.tab} />
        {f.proposalId && <input type="hidden" name="proposal" value={f.proposalId} />}
        <label className="text-gray-800">Outcome
          <select name="outcome" defaultValue={f.outcome} className={`ml-2 ${selectCls}`}>
            <option value="all">All</option>
            <option value="failure">Failures only</option>
          </select>
        </label>
        {f.tab === "events" && (
          <label className="text-gray-800">Step
            <select name="step" defaultValue={f.step ?? ""} className={`ml-2 ${selectCls}`}>
              <option value="">All steps</option>
              {LOG_STEPS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        )}
        <label className="text-gray-800">Client or company
          <input name="q" defaultValue={f.q} maxLength={80} className={`ml-2 ${selectCls}`} />
        </label>
        <button type="submit" className="rounded bg-gray-900 px-3 py-1.5 text-white">Filter</button>
        <Link href="/log" className="py-1.5 underline">Clear</Link>
      </form>
      {f.proposalId && (
        <p className="text-sm text-gray-700">
          Showing one proposal only (<Link href={`/proposals/${f.proposalId}`} className="underline">open it</Link>,{" "}
          <Link href={logHref({ ...f, page: 1 }, { proposalId: null })} className="underline">show all</Link>).
        </p>
      )}

      {loadError && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">Could not load the log: {loadError}</p>}
      {!loadError && rows.length === 0 ? (
        <p className="rounded border border-dashed border-gray-300 p-6 text-center text-gray-600">Nothing matches these filters.</p>
      ) : f.tab === "events" ? (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300 text-gray-700"><th className="py-2 pr-2">Time (UTC)</th><th className="pr-2">Proposal</th><th className="pr-2">Who</th><th className="pr-2">Step</th><th className="pr-2">Outcome</th><th>Message</th></tr>
          </thead>
          <tbody>
            {(rows as EventRow[]).map((r) => (
              <tr key={r.id} className={`border-b border-gray-200 align-top ${r.outcome === "failure" ? "bg-red-50 text-red-900" : "text-gray-900"}`}>
                <td className="whitespace-nowrap py-2 pr-2">{utcSeconds(r.created_at)}</td>
                <td className="pr-2"><Link href={`/proposals/${r.proposal_id}`} className="underline">{label.get(r.proposal_id) ?? r.proposal_id.slice(0, 8)}</Link></td>
                <td className="pr-2 break-all">{r.actor_id ? emails[r.actor_id] ?? r.actor_id.slice(0, 8) : "public page"}</td>
                <td className="pr-2">{r.step}</td>
                <td className={`pr-2 ${r.outcome === "failure" ? "font-semibold" : ""}`}>{r.outcome}</td>
                <td>
                  <details>
                    <summary className="cursor-pointer">{r.message || "(no message)"}</summary>
                    <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-gray-900 p-3 text-xs text-gray-100">
                      {r.details ? JSON.stringify(r.details, null, 2) : "No details."}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-gray-300 text-gray-700"><th className="py-2 pr-2">Time (UTC)</th><th className="pr-2">Proposal</th><th className="pr-2">Provider</th><th className="pr-2">To</th><th className="pr-2">Outcome</th><th className="pr-2">Idempotency key</th><th className="pr-2">Message id</th><th>Error</th></tr>
          </thead>
          <tbody>
            {(rows as AttemptRow[]).map((r) => (
              <tr key={r.id} className={`border-b border-gray-200 align-top ${r.outcome === "failure" ? "bg-red-50 text-red-900" : "text-gray-900"}`}>
                <td className="whitespace-nowrap py-2 pr-2">{utcSeconds(r.created_at)}</td>
                <td className="pr-2"><Link href={`/proposals/${r.proposal_id}`} className="underline">{label.get(r.proposal_id) ?? r.proposal_id.slice(0, 8)}</Link></td>
                <td className="pr-2">{r.provider}</td>
                <td className="pr-2 break-all">{r.to_email}</td>
                <td className={`pr-2 ${r.outcome === "failure" ? "font-semibold" : ""}`}>{r.outcome}</td>
                <td className="pr-2 break-all font-mono text-xs">{r.idempotency_key}</td>
                <td className="pr-2 break-all font-mono text-xs">{r.provider_message_id ?? ""}</td>
                <td className="break-words">{r.error ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager f={f} hasNext={hasNext} />
    </div>
  );
}

export default function LogPage(props: { searchParams: SP }) {
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Log</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
