import { Suspense } from "react";
import { CheckCircle2, MessageSquareWarning } from "lucide-react";
import { requireSession } from "@/lib/session";
import { Alert } from "@/components/ui/Alert";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/Badge";
import { Card, Section } from "@/components/ui/Card";
import { Field, Textarea } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { PendingButton } from "@/components/PendingButton";
import { INTAKE_FIELDS } from "@/lib/validation/intake";
import { SECTION_KEYS, type Finding } from "@/lib/generation/types";
import { MAX_COMMENT } from "@/lib/approval/service";
import { profileLabels } from "@/lib/approval/people";
import { FindingsPanel, SectionCard, type SectionVersion } from "@/app/(app)/proposals/[id]/sections-view";
import { approveAction, requestChangesAction } from "./actions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const Message = ({ children }: { children: React.ReactNode }) => (
  <div className="space-y-3">
    <Alert tone="warning">{children}</Alert>
    <BackLink href="/approvals">Back to approvals</BackLink>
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
    <div className="space-y-5">
      <header className="space-y-2">
        <BackLink href="/approvals">Back to approvals</BackLink>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="break-words text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{p.company_name || "Proposal"}</h1>
          <StatusBadge status={p.status} />
        </div>
        <p className="text-sm text-slate-600">
          Submitted by <strong className="font-semibold text-slate-800">{submittedBy}</strong>
          {submit?.created_at ? <> on <strong className="num font-semibold text-slate-800">{String(submit.created_at).replace("T", " ").slice(0, 16)} UTC</strong></> : null}
          {submitDetails.round ? <> (round {submitDetails.round})</> : null}. Read-only review.
        </p>
      </header>

      {notice && <Alert tone="error">{notice}</Alert>}

      {pending && !isCreator ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-4 sm:p-5">
            <form action={approveAction} className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><CheckCircle2 className="size-5 text-success-700" aria-hidden />Approve</h2>
              <input type="hidden" name="proposal_id" value={id} />
              <Field label="Comment (optional)" htmlFor="approve-comment">
                <Textarea id="approve-comment" name="comment" rows={3} maxLength={MAX_COMMENT} />
              </Field>
              <PendingButton label="Approve" pendingLabel="Approving..." variant="primary" size="md" className="w-full sm:w-auto" />
            </form>
          </Card>
          <Card className="border-danger-200 p-4 sm:p-5">
            <form action={requestChangesAction} className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><MessageSquareWarning className="size-5 text-danger-700" aria-hidden />Request changes</h2>
              <input type="hidden" name="proposal_id" value={id} />
              <Field label="Comment (required: say what to fix)" htmlFor="changes-comment" required>
                <Textarea id="changes-comment" name="comment" rows={3} required maxLength={MAX_COMMENT} />
              </Field>
              <PendingButton label="Request changes" pendingLabel="Sending..." variant="danger" size="md" className="w-full sm:w-auto" />
            </form>
          </Card>
        </div>
      ) : pending ? (
        <Alert tone="warning">You created this proposal, so you cannot decide on it. Another manager must do that.</Alert>
      ) : (
        <Alert tone="info">This proposal is &ldquo;{String(p.status).replace(/_/g, " ")}&rdquo;, so it is no longer waiting for a decision.</Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="order-2 min-w-0 lg:order-none">
          <Card className="divide-y divide-slate-100">
            {sections.length === 0 && <p className="p-6 text-sm text-slate-600">No proposal text has been generated yet.</p>}
            {sections.map((x) => (
              <SectionCard key={x.section_key} proposalId={id} canEdit={false} findings={findings} versions={[x]} />
            ))}
          </Card>
        </div>
        <div className="order-1 space-y-5 lg:order-none">
          <Section title="Gaps and warnings"><FindingsPanel proposalId={id} sections={sections} findings={findings} canEdit={false} /></Section>
          <Section title="Supporting material">
            {(materials ?? []).length === 0 ? (
              <p className="text-sm text-slate-600">No supporting material.</p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {materials!.map((m) => (
                  <li key={m.id} className="rounded-control bg-slate-50 p-3">
                    <div className="font-medium text-slate-900">
                      {m.filename ?? "Pasted text"}
                      {m.size_bytes != null && <span className="num ml-2 font-normal text-slate-600">{(m.size_bytes / 1024).toFixed(1)} KB</span>}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{(m.extracted_text ?? "").slice(0, 600)}{(m.extracted_text ?? "").length > 600 ? "..." : ""}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Intake">
            <dl className="space-y-3 text-sm">
              {INTAKE_FIELDS.map((f) => {
                const value = p[f.key] as string | null;
                return (
                  <div key={f.key}>
                    <dt className="text-xs font-medium text-slate-600">{f.label}</dt>
                    <dd className="whitespace-pre-wrap break-words text-slate-900">{value || <span className="text-warning-800">Not provided</span>}</dd>
                  </div>
                );
              })}
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
}

export default function ReviewPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  return (
    <main>
      <Suspense fallback={<div className="space-y-4"><Skeleton className="h-8 w-72" /><Skeleton className="h-40" /><Skeleton className="h-96" /></div>}>
        <Review params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
