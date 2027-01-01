import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { FileText, Pencil, Upload } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card, Section } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Textarea } from "@/components/ui/Field";
import { Panel } from "@/components/ui/Panel";
import { Skeleton } from "@/components/ui/Skeleton";
import { Stepper } from "@/components/ui/Stepper";
import { lifecycleSteps } from "@/lib/lifecycle";
import { INTAKE_FIELDS } from "@/lib/validation/intake";
import { addMaterial } from "./actions";
import { generateSections } from "./generate-action";
import { submitProposal } from "./submit-action";
import { sendProposal } from "./send-action";
import { sendProgress, staleMessage } from "@/lib/delivery/stale";
import { formatUtc } from "@/lib/last-error";
import { profileLabels } from "@/lib/approval/people";
import { canOpenAdmin } from "@/lib/roles";
import { canSeeLinkCode, linkCode } from "@/lib/delivery/link-code";
import { getLinkSecret } from "@/lib/delivery/link-secret";
import { ActivityPanel, type ActivityEvent, type ClientResponse } from "./activity-panel";
import { PendingButton } from "@/components/PendingButton";
import { GenerateButton } from "./generate-button";
import { FindingsPanel, SectionCard, type SectionVersion } from "./sections-view";
import { FALLBACK_LABEL } from "@/lib/generation/template";
import { SECTION_KEYS, type Finding } from "@/lib/generation/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Server actions on this page call Claude (generate, regenerate) or the email provider (send).
export const maxDuration = 60;

function NotFound() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 py-8">
      <h1 className="text-xl font-semibold text-slate-900">Proposal not found</h1>
      <p className="text-slate-700">It may not exist, or you may not have access to it.</p>
      <BackLink href="/proposals">Back to proposals</BackLink>
    </main>
  );
}

async function Detail({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { notice, ok } = await searchParams;
  const { supabase, user, role } = await requireSession();
  if (!UUID_RE.test(id)) return <NotFound />;

  // RLS: a salesperson gets only their own row, a manager or admin any row.
  const { data: p } = await supabase.from("proposals").select("*").eq("id", id).maybeSingle();
  if (!p) return <NotFound />;
  const { data: materials } = await supabase
    .from("proposal_materials").select("id, filename, size_bytes, extracted_text, created_at")
    .eq("proposal_id", id).order("created_at");

  const { data: versionRows } = await supabase
    .from("proposal_sections").select("section_key, title, content, version, is_current, source, instruction, created_at")
    .eq("proposal_id", id).order("version", { ascending: false });
  const allVersions = (versionRows ?? []) as SectionVersion[];
  const sections = SECTION_KEYS.flatMap((k) => allVersions.filter((r) => r.section_key === k && r.is_current));
  const { data: intakeEvents } = await supabase
    .from("proposal_events").select("created_at, details")
    .eq("proposal_id", id).eq("step", "intake").order("created_at", { ascending: false }).limit(10);
  const { data: genEvent } = await supabase
    .from("proposal_events").select("outcome, details")
    .eq("proposal_id", id).eq("step", "generate").eq("outcome", "success")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  // Who approved or asked for changes last (the owner can read the events of their own proposals).
  const { data: decisionEvent } = await supabase
    .from("proposal_events").select("step, created_at, details, actor_id")
    .eq("proposal_id", id).in("step", ["approve", "reject"]).eq("outcome", "success")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: activity } = await supabase
    .from("proposal_events").select("id, step, outcome, message, created_at, actor_id")
    .eq("proposal_id", id).order("created_at", { ascending: false }).limit(15);
  // What the client did on the public page (client_accepted / client_comment events, written with no actor).
  const { data: clientRows } = await supabase
    .from("proposal_events").select("id, created_at, details")
    .eq("proposal_id", id).eq("step", "document").eq("outcome", "success")
    .in("details->>event", ["client_accepted", "client_comment"]).order("created_at", { ascending: true });
  const clientResponse: ClientResponse = {
    acceptedAt: (clientRows ?? []).find((r) => (r.details as { event?: string } | null)?.event === "client_accepted")?.created_at as string ?? null,
    comments: (clientRows ?? []).flatMap((r) => {
      const d = r.details as { event?: string; text?: string } | null;
      return d?.event === "client_comment" && typeof d.text === "string" ? [{ id: r.id as string, at: r.created_at as string, text: d.text }] : [];
    }),
  };
  // "Full name (email)" for the people named on this page (service role; the session was checked above).
  const labels = await profileLabels([
    ...(activity ?? []).map((e) => (e.actor_id as string | null) ?? ""),
    (decisionEvent?.actor_id as string | null) ?? "", (p.created_by as string) ?? "",
  ]);
  const { data: sendEvent } = await supabase
    .from("proposal_events").select("details")
    .eq("proposal_id", id).eq("step", "send").eq("outcome", "success")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const sentVia = ((sendEvent?.details ?? {}) as { provider?: string; to?: string });
  const decisionBy = (decisionEvent?.actor_id && labels[decisionEvent.actor_id as string])
    || ((decisionEvent?.details ?? {}) as { by_email?: string | null }).by_email || "a manager";
  const gen = (genEvent?.details ?? {}) as {
    model?: string; used_fallback?: boolean; failure_reason?: string; materials_truncated?: boolean;
  };
  const findings = ((p.gaps ?? []) as Finding[]);
  const usedFallback = sections.some((x) => x.content.startsWith(FALLBACK_LABEL));
  const isOwner = p.created_by === user.id;
  // Client access code, calculated from the latest successful send attempt (never stored). Owner, managers and admins only.
  let accessCode: string | null = null;
  if (canSeeLinkCode({ role: role ?? "", userId: user.id, ownerId: p.created_by as string, status: p.status as string })) {
    const secret = getLinkSecret();
    if (secret) {
      const { data: okAttempt } = await supabase.from("send_attempts").select("id")
        .eq("proposal_id", id).eq("outcome", "success").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (okAttempt?.id) accessCode = linkCode(secret, okAttempt.id as string);
    }
  }
  const baseUrl = (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  const clientLink = `${baseUrl}/p/${p.share_token}`;
  const progress = sendProgress(p.status, p.updated_at as string, new Date());
  const canEdit = isOwner && role === "salesperson" && ["draft", "changes_requested"].includes(p.status);
  // Intake was changed after the sections were generated, and some section is older than that change.
  const lastIntakeChange = (intakeEvents ?? []).find((e) => (e.details as { after_generation?: boolean } | null)?.after_generation)?.created_at;
  const oldestSection = sections.map((x) => x.created_at).sort()[0];
  const intakeStale = !!lastIntakeChange && !!oldestSection && lastIntakeChange > oldestSection;

  const fileCount = (materials ?? []).filter((m) => m.filename).length;
  const canAdd = p.created_by === user.id && ["draft", "changes_requested"].includes(p.status);
  const err = p.last_error as { step?: string; message?: string; at?: string } | null;

  const owner = labels[p.created_by as string] ?? (p.salesperson_name as string);
  const showSend = isOwner && role === "salesperson" && ["approved", "send_failed"].includes(p.status);
  const canGenerate = sections.length === 0 && isOwner && role === "salesperson" && ["draft", "changes_requested"].includes(p.status);
  const canSubmit = canEdit && sections.length > 0;
  const noticeDuplicatesError = !!(err && notice && err.message && notice.includes(err.message));

  return (
    <main className="space-y-5">
      <header className="space-y-3">
        <BackLink href="/proposals">Back to proposals</BackLink>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="break-words text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{p.company_name || "Proposal"}</h1>
              <StatusBadge status={p.status} />
            </div>
            <p className="text-sm text-slate-600">
              {p.client_name}
              <span aria-hidden> &middot; </span>Owner: {owner}
              <span aria-hidden> &middot; </span>Call <span className="num">{String(p.date_of_call ?? "").slice(0, 10)}</span>
            </p>
          </div>
          {/* The one primary action for the current state. */}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {canGenerate && (
              <form action={generateSections}>
                <input type="hidden" name="proposal_id" value={id} />
                <GenerateButton />
              </form>
            )}
            {canSubmit && (
              <form action={submitProposal}>
                <input type="hidden" name="proposal_id" value={id} />
                <PendingButton label="Submit for approval" pendingLabel="Submitting..." variant="primary" size="md" className="w-full sm:w-auto" />
              </form>
            )}
            {showSend && (
              <form action={sendProposal}>
                <input type="hidden" name="proposal_id" value={id} />
                <PendingButton label={p.status === "send_failed" ? "Retry send" : "Send to client"} pendingLabel="Sending..." variant="primary" size="md" className="w-full sm:w-auto" />
              </form>
            )}
            {canEdit && <Link href={`/proposals/${id}/edit`} className={buttonClass("secondary")}><Pencil className="size-4" aria-hidden />Edit intake</Link>}
          </div>
        </div>
        <Card className="px-3 py-3 sm:px-5"><Stepper steps={lifecycleSteps(p.status)} /></Card>
      </header>

      <div className="space-y-3">
        {notice && <Alert tone={ok ? "success" : "warning"}>{notice}</Alert>}
        {err && !noticeDuplicatesError && (
          <Alert tone="error" title={<>Failed at step &ldquo;{err.step ?? "unknown"}&rdquo;{err.at ? ` at ${formatUtc(err.at)}` : ""}</>}>{err.message}</Alert>
        )}
        {p.status === "pending_approval" && (
          <Alert tone="warning" title="Waiting for approval."
            actions={role === "manager" && p.created_by !== user.id ? <Link href={`/approvals/${id}`} className={buttonClass("secondary", "sm")}>Review and decide</Link> : undefined}>
            The proposal is read-only until a manager responds.
          </Alert>
        )}
        {p.status === "changes_requested" && (
          <Alert tone="error" title={<>Changes requested by {decisionBy}:</>}>
            {p.approval_comment || "(no comment)"}
            {isOwner && <div className="mt-1 text-slate-700">You can edit the proposal again, then submit it once more.</div>}
          </Alert>
        )}
        {p.status === "approved" && (
          <Alert tone="success" title={<>Approved by {decisionBy} on {p.approved_at ? String(p.approved_at).slice(0, 10) : "(date unknown)"}.</>}>
            {p.approval_comment ? <>Comment: {p.approval_comment}</> : null}
          </Alert>
        )}
        {progress.kind === "in_progress" && (
          <Alert tone="info" title="A send is in progress.">This page does not update by itself; reload in a moment.</Alert>
        )}
        {progress.kind === "stale" && (
          <Alert tone="error"
            actions={isOwner && role === "salesperson" ? (
              <form action={sendProposal}>
                <input type="hidden" name="proposal_id" value={id} />
                <PendingButton label="Retry send" pendingLabel="Sending..." variant="primary" />
              </form>
            ) : undefined}>
            {staleMessage(progress.minutes, isOwner && role === "salesperson")}
          </Alert>
        )}
        {p.status === "sent" && (
          <Alert tone="success" title={<>Sent to {sentVia.to ?? p.client_email} on {p.sent_at ? String(p.sent_at).slice(0, 10) : "(date unknown)"} via {sentVia.provider ?? "(unknown provider)"}.</>}>
            {sentVia.provider === "mailtrap" && <div>Mailtrap sandbox: the email was captured in the Mailtrap inbox, not delivered to the client&apos;s mailbox.</div>}
            {isOwner && baseUrl && <div className="break-all">Client page: <a href={clientLink} className="font-medium underline">{clientLink}</a></div>}
          </Alert>
        )}
        {sections.length > 0 && usedFallback && (
          <Alert tone="warning" title="Template draft, not AI-written.">
            Claude could not produce a valid proposal{gen.failure_reason ? `: ${gen.failure_reason}` : ""}. The sections below were filled from the intake fields. You can still edit them.
          </Alert>
        )}
        {sections.length > 0 && gen.materials_truncated && (
          <Alert tone="warning">The supporting material was too long and was truncated before it was sent to Claude.</Alert>
        )}
        {intakeStale && <Alert tone="warning">Intake changed after generation; regenerate sections to apply it.</Alert>}
      </div>

      {/* Phones: one column (next step, document, then the side panels). From 1024px: document left, panels right. */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="order-2 min-w-0 lg:order-none lg:col-start-1 lg:row-start-1">
          {sections.length === 0 ? (
            <EmptyState icon={FileText} title="No proposal text yet">
              {canGenerate ? "Use Generate proposal (top right) to draft all six sections from the intake and supporting material." : "No proposal text has been generated yet."}
            </EmptyState>
          ) : (
            <Card className="divide-y divide-slate-100">
              {!usedFallback && gen.model && (
                <p className="px-4 py-2.5 text-xs text-slate-600 sm:px-8">Generated by <strong className="font-semibold text-slate-800">{gen.model}</strong>.</p>
              )}
              {sections.map((x) => (
                <SectionCard key={x.section_key} proposalId={id} canEdit={canEdit} findings={findings}
                  versions={allVersions.filter((v) => v.section_key === x.section_key)} />
              ))}
            </Card>
          )}
        </div>

        <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5">
          <div className="order-1 lg:order-none">
            <Section title="Next step">
              <div className="space-y-3 text-sm text-slate-800">
                {p.status === "draft" || p.status === "changes_requested" ? (
                  isOwner && role === "salesperson"
                    ? <p>{sections.length === 0 ? "Generate the proposal text from the intake and supporting material." : "Review each section, resolve open gaps, then submit for approval."}</p>
                    : <p>This proposal is still being prepared by {owner}.</p>
                ) : p.status === "pending_approval" ? (
                  <p>A manager needs to review and approve it.</p>
                ) : showSend ? (
                  <>
                    <p>Approved. Review the details, then use <strong>{p.status === "send_failed" ? "Retry send" : "Send to client"}</strong> at the top of the page.</p>
                    <dl className="space-y-1.5 rounded-control bg-slate-50 p-3">
                      <div><dt className="text-xs font-medium text-slate-600">To</dt><dd className="break-all">{p.client_name} &lt;{p.client_email}&gt;</dd></div>
                      <div><dt className="text-xs font-medium text-slate-600">Subject</dt><dd>Proposal for {p.company_name}</dd></div>
                      <div><dt className="text-xs font-medium text-slate-600">Link</dt><dd className="break-all">{baseUrl ? <a href={clientLink} className="font-medium text-primary-700 underline">{clientLink}</a> : <span className="text-danger-700">APP_BASE_URL is not set</span>}</dd></div>
                    </dl>
                    {p.status === "send_failed" && <p className="text-xs text-slate-600">Retrying reuses the same idempotency key, so the client cannot receive the proposal twice.</p>}
                  </>
                ) : p.status === "approved" ? (
                  <p>Approved. The salesperson who owns it can send it to the client.</p>
                ) : p.status === "sent" ? (
                  <>
                    <p>The proposal has been sent. Nothing more to do.</p>
                    {accessCode && (
                      <dl className="rounded-control bg-slate-50 p-3" data-testid="client-access-code">
                        <dt className="text-xs font-medium text-slate-600">Client access code</dt>
                        <dd className="mt-0.5 font-mono text-base font-semibold tracking-widest text-slate-900">{accessCode}</dd>
                      </dl>
                    )}
                  </>
                ) : (
                  <p>Sending is in progress.</p>
                )}
                {canSubmit && <p className="text-xs text-slate-600">Open gaps and unsupported numbers that are not dismissed block submission.</p>}
                {!isOwner && <p className="text-xs text-slate-600">You have read-only access to this proposal.</p>}
              </div>
            </Section>
          </div>

          {sections.length > 0 && (
            <div className="order-3 lg:order-none">
              <Panel id="findings" title="Gaps and warnings" defaultOpen={findings.some((f) => f.type === "gap" || !f.dismissed)}>
                <FindingsPanel proposalId={id} sections={sections} findings={findings} canEdit={canEdit} />
              </Panel>
            </div>
          )}

          <div className="order-4 lg:order-none">
            <Panel id="material" title="Supporting material" count={(materials ?? []).length}>
              {(materials ?? []).length === 0 ? (
                <p className="text-sm text-slate-600">No supporting material yet.</p>
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {materials!.map((m) => (
                    <li key={m.id} className="rounded-control bg-slate-50 p-3">
                      <div className="font-medium text-slate-900">
                        {m.filename ?? "Pasted text"}
                        {m.size_bytes != null && <span className="num ml-2 font-normal text-slate-600">{(m.size_bytes / 1024).toFixed(1)} KB</span>}
                      </div>
                      <p className="mt-1 break-words text-slate-700">
                        {(m.extracted_text ?? "").slice(0, 200)}{(m.extracted_text ?? "").length > 200 ? "..." : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {canAdd && (
                <form action={addMaterial} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  <input type="hidden" name="proposal_id" value={id} />
                  <Field label="Paste notes or text" htmlFor="material-pasted">
                    <Textarea id="material-pasted" name="pasted_text" rows={3} />
                  </Field>
                  <Field label={`Upload files (.txt, .md, .pdf; 3 files max in total, 4 MB each, about 4 MB per submit in total; ${fileCount} used)`} htmlFor="material-files">
                    <input id="material-files" name="files" type="file" multiple accept=".txt,.md,.pdf"
                      className="block w-full cursor-pointer rounded-control border border-dashed border-slate-300 bg-slate-50 p-2.5 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-700" />
                  </Field>
                  <Button type="submit" variant="secondary" icon={<Upload className="size-4" aria-hidden />}>Add material</Button>
                </form>
              )}
            </Panel>
          </div>

          <div className="order-5 lg:order-none">
            <Panel id="intake" title="Intake summary">
              <dl className="space-y-3 text-sm">
                {INTAKE_FIELDS.map((f) => {
                  const value = p[f.key] as string | null;
                  return (
                    <div key={f.key}>
                      <dt className="text-xs font-medium text-slate-600">{f.label}</dt>
                      <dd className="whitespace-pre-wrap break-words text-slate-900">
                        {value || <span className="text-warning-800">Not provided</span>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </Panel>
          </div>

          <div className="order-6 lg:order-none">
            <ActivityPanel
              proposalId={id}
              showLogLink={canOpenAdmin(role)}
              clientResponse={clientResponse}
              events={(activity ?? []).map((e) => ({ id: e.id, step: e.step, outcome: e.outcome, message: e.message, created_at: e.created_at, who: e.actor_id ? labels[e.actor_id as string] ?? null : null })) as ActivityEvent[]}
            />
          </div>
        </div>
      </div>
    </main>
  );
}

function DetailSkeleton() {
  return (
    <main className="space-y-5" aria-busy="true" aria-label="Loading proposal">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-20" />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]"><Skeleton className="h-96" /><Skeleton className="h-64" /></div>
    </main>
  );
}

export default function ProposalPage(props: PageProps<"/proposals/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <Detail params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
