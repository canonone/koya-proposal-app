import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { canOpenAdmin, personLabel } from "@/lib/roles";
import { aggregateUsage, byModel, parseRange, type UsageEvent, type UsageRow } from "@/lib/usage";

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const nowUtc = () => new Date(); // module level: components must not call Date.now() directly

function Table({ title, rows }: { title: string; rows: UsageRow[] }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold text-gray-900">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-gray-600">No calls in this range.</p> : (
        <table className="w-full border-collapse text-left text-sm">
          <thead><tr className="border-b border-gray-300 text-gray-700"><th className="py-2 pr-2">Name</th><th className="pr-2">Calls</th><th className="pr-2">Input tokens</th><th className="pr-2">Output tokens</th><th className="pr-2">Fallbacks</th><th>Failures</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-gray-200 text-gray-900">
                <td className="py-2 pr-2 break-all">{r.key}</td><td className="pr-2">{r.calls}</td>
                <td className="pr-2">{r.inputTokens.toLocaleString("en-US")}</td><td className="pr-2">{r.outputTokens.toLocaleString("en-US")}</td>
                <td className="pr-2">{r.fallbacks}</td><td>{r.failures}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const { role } = await requireSession();
  if (!canOpenAdmin(role)) {
    return <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">Usage is for admins only.</p>;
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

  return (
    <>
      <form method="get" className="flex flex-wrap items-end gap-3 rounded border border-gray-200 bg-white p-3 text-sm">
        <label className="text-gray-800">From <input type="date" name="from" defaultValue={range.from} className="ml-2 rounded border border-gray-300 px-2 py-1.5 text-gray-900" /></label>
        <label className="text-gray-800">To <input type="date" name="to" defaultValue={range.to} className="ml-2 rounded border border-gray-300 px-2 py-1.5 text-gray-900" /></label>
        <button type="submit" className="rounded bg-gray-900 px-3 py-1.5 text-white">Apply</button>
      </form>
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">Could not load usage: {error.message}</p>}
      {events.length >= 5000 && <p className="text-sm text-amber-800">Showing the newest 5,000 events only; narrow the date range.</p>}
      <Table title="By model" rows={aggregateUsage(events, byModel)} />
      <Table title="By person" rows={aggregateUsage(events, (e) => (e.actor_id ? names.get(e.actor_id) ?? e.actor_id.slice(0, 8) : "(unknown)"))} />
    </>
  );
}

export default function UsagePage(props: { searchParams: SP }) {
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Usage</h1>
      <p className="text-sm text-gray-600">Claude calls from generate and regenerate events (UTC dates).</p>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}><Content searchParams={props.searchParams} /></Suspense>
    </main>
  );
}
