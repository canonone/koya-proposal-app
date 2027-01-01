import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { StatusBadge } from "@/components/StatusBadge";
import { PendingButton } from "@/components/PendingButton";
import { INTAKE_FIELDS } from "@/lib/validation/intake";
import { SECTION_KEYS, type Finding } from "@/lib/generation/types";
import { MAX_COMMENT } from "@/lib/approval/service";
import { profileLabels } from "@/lib/approval/people";
import { FindingsPanel, SectionCard, type SectionVersion } from "@/app/(app)/proposals/[id]/sections-view";
import { approveAction, requestChangesAction } from "./actions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const areaCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

const Message = ({ children }: { children: React.ReactNode }) => (
  <div className="space-y-3">
    <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">{children}</p>
    <Link href="/approvals" className="text-sm underline">&larr; Back to approvals</Link>
  </div>
);

async function Review({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }>;
}) {
  const { id } = await params;
  const { notice } = await searchParams;
  const { supabase, user, role } = await requireSession();
  if (role !== "manager") return <Message>Only managers can review proposals here.</Message>;
  if (!UUID_RE.test(id)) return <Message>Proposal not found.</Message>;

  const { data: p } = await supabase.from("proposals").select("*").eq("id", id).maybeSingle();
  if (!p) return <Message>Proposal not found.</Message>;

  const [{ data: materials }, { data: versionRows }, { data: submit }] = await Promise.all([
    supabase.from("proposal_materials").select("id, filename, size_bytes, extracted_text").eq("proposal_id", id).order("created_at"),
    supabase.from("proposal_sections").select("section_key, title, content, version, is_current, source, instruction, created_at")
      .eq("proposal_id", id).eq("is_current", true),
    supabase.from("proposal_events").select("created_at, details").eq("proposal_id", id).eq("step", "submit").eq("outcome", "success")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const current = (versionRows ?? []) as SectionVersion[];
  const sections = SECTION_KEYS.flatMap((k) => current.filter((r) => r.section_key === k));
  const findings = (p.gaps ?? []) as Finding[];
  const names = await profileLabels([p.created_by as string]);
  const submittedBy = names[p.created_by as string] ?? (p.salesperson_name as string);
  const isCreator = p.created_by === user.id;
  const pending = p.status === "pending_approval";
  const submitDetails = (submit?.details ?? {}) as { round?: number };

  return (
    <div className="space-y-6">
      <Link href="/approvals" className="text-sm text-gray-600 underline">&larr; Back to approvals</Link>
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">{p.company_name || "Proposal"}</h1>
        <StatusBadge status={p.status} />
      </div>
      <p className="text-sm text-gray-700">
        Submitted by <strong>{submittedBy}</strong>
        {submit?.created_at ? <> on <strong>{String(submit.created_at).replace("T", " ").slice(0, 16)} UTC</strong></> : null}
        {submitDetails.round ? <> (round {submitDetails.round})</> : null}. Read-only review.
      </p>

      {notice && (
        <div role="alert" className="whitespace-pre-line rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{notice}</div>
      )}

      {pending && !isCreator ? (
        <section className="grid gap-4 rounded border border-gray-200 bg-white p-4 md:grid-cols-2">
          <form action={approveAction} className="space-y-2">
            <h2 className="font-semibold text-gray-900">Approve</h2>
            <input type="hidden" name="proposal_id" value={id} />
            <label className="block text-sm text-gray-800">
              Comment (optional)
              <textarea name="comment" rows={3} maxLength={MAX_COMMENT} className={areaCls} />
            </label>
            <PendingButton label="Approve" pendingLabel="Approving..." className="rounded bg-green-700 px-4 py-2 text-sm text-white disabled:opacity-60" />
          </form>
          <form action={requestChangesAction} className="space-y-2">
            <h2 className="font-semibold text-gray-900">Request changes</h2>
            <input type="hidden" name="proposal_id" value={id} />
            <label className="block text-sm text-gray-800">
              Comment (required: say what to fix)
              <textarea name="comment" rows={3} required maxLength={MAX_COMMENT} className={areaCls} />
            </label>
            <PendingButton label="Request changes" pendingLabel="Sending..." className="rounded bg-orange-700 px-4 py-2 text-sm text-white disabled:opacity-60" />
          </form>
        </section>
      ) : pending ? (
        <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">You created this proposal, so you cannot decide on it. Another manager must do that.</p>
      ) : (
        <p className="rounded border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
          This proposal is &ldquo;{String(p.status).replace(/_/g, " ")}&rdquo;, so it is no longer waiting for a decision.
        </p>
      )}

      <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900">Intake</h2>
        <dl className="space-y-3 text-sm">
          {INTAKE_FIELDS.map((f) => {
            const value = p[f.key] as string | null;
            return (
              <div key={f.key}>
                <dt className="font-medium text-gray-700">{f.label}</dt>
                <dd className="whitespace-pre-wrap text-gray-900">{value || <span className="text-amber-700">Not provided</span>}</dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900">Supporting material</h2>
        {(materials ?? []).length === 0 ? (
          <p className="text-sm text-gray-600">No supporting material.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {materials!.map((m) => (
              <li key={m.id} className="rounded bg-gray-50 p-3">
                <div className="font-medium text-gray-900">
                  {m.filename ?? "Pasted text"}
                  {m.size_bytes != null && <span className="ml-2 font-normal text-gray-600">{(m.size_bytes / 1024).toFixed(1)} KB</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-gray-700">{(m.extracted_text ?? "").slice(0, 600)}{(m.extracted_text ?? "").length > 600 ? "..." : ""}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <FindingsPanel proposalId={id} sections={sections} findings={findings} canEdit={false} />
      {sections.map((x) => (
        <SectionCard key={x.section_key} proposalId={id} canEdit={false} findings={findings} versions={[x]} />
      ))}
    </div>
  );
}

export default function ReviewPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-8">
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Review params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
