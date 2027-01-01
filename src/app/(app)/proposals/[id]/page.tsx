import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { StatusBadge } from "@/components/StatusBadge";
import { INTAKE_FIELDS } from "@/lib/validation/intake";
import { addMaterial } from "./actions";
import { generateSections } from "./generate-action";
import { submitProposal } from "./submit-action";
import { sendProposal } from "./send-action";
import { sendProgress, staleMessage } from "@/lib/delivery/stale";
import { formatUtc } from "@/lib/last-error";
import { profileLabels } from "@/lib/approval/people";
import { canOpenAdmin } from "@/lib/roles";
import { ActivityPanel, type ActivityEvent } from "./activity-panel";
import { PendingButton } from "@/components/PendingButton";
import { GenerateButton } from "./generate-button";
import { FindingsPanel, SectionCard, type SectionVersion } from "./sections-view";
import { FALLBACK_LABEL } from "@/lib/generation/template";
import { SECTION_KEYS, type Finding } from "@/lib/generation/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const inputCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

// Server actions on this page call Claude (generate, regenerate) or the email provider (send).
export const maxDuration = 60;

function NotFound() {
  return (
    <main className="mx-auto max-w-2xl space-y-3 p-8">
      <h1 className="text-xl font-semibold text-gray-900">Proposal not found</h1>
      <p className="text-gray-700">It may not exist, or you may not have access to it.</p>
      <Link href="/proposals" className="text-sm underline">&larr; Back to proposals</Link>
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

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <Link href="/proposals" className="text-sm text-gray-600 underline">&larr; Back to proposals</Link>
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">{p.company_name || "Proposal"}</h1>
        <StatusBadge status={p.status} />
      </div>

      {notice && (
        <div role="status" className={`whitespace-pre-line rounded border p-3 text-sm ${ok ? "border-green-200 bg-green-50 text-green-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {notice}
        </div>
      )}
      {err && !(notice && err.message && notice.includes(err.message)) && (
        <div role="alert" className="whitespace-pre-line rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <strong>Failed at step &ldquo;{err.step ?? "unknown"}&rdquo;{err.at ? ` at ${formatUtc(err.at)}` : ""}:</strong> {err.message}
        </div>
      )}

      {p.status === "pending_approval" && (
        <div role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Waiting for approval.</strong> The proposal is read-only until a manager responds.
          {role === "manager" && p.created_by !== user.id && (
            <> <Link href={`/approvals/${id}`} className="underline">Review and decide</Link></>
          )}
        </div>
      )}
      {p.status === "changes_requested" && (
        <div role="status" className="whitespace-pre-line rounded border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
          <strong>Changes requested by {decisionBy}:</strong> {p.approval_comment || "(no comment)"}
          {isOwner && <div className="mt-1 text-orange-800">You can edit the proposal again, then submit it once more.</div>}
        </div>
      )}
      {p.status === "approved" && (
        <div role="status" className="whitespace-pre-line rounded border border-green-300 bg-green-50 p-3 text-sm text-green-900">
          <strong>Approved by {decisionBy} on {p.approved_at ? String(p.approved_at).slice(0, 10) : "(date unknown)"}.</strong>
          {p.approval_comment ? <> Comment: {p.approval_comment}</> : null}
        </div>
      )}

      {isOwner && role === "salesperson" && ["approved", "send_failed"].includes(p.status) && (
        <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">Send to client</h2>
          <dl className="space-y-1 text-sm text-gray-900">
            <div><dt className="inline font-medium text-gray-700">To: </dt><dd className="inline">{p.client_name} &lt;{p.client_email}&gt;</dd></div>
            <div><dt className="inline font-medium text-gray-700">Subject: </dt><dd className="inline">Proposal for {p.company_name}</dd></div>
            <div><dt className="inline font-medium text-gray-700">Link: </dt><dd className="inline break-all">{baseUrl ? <a href={clientLink} className="underline">{clientLink}</a> : <span className="text-red-800">APP_BASE_URL is not set</span>}</dd></div>
          </dl>
          <form action={sendProposal}>
            <input type="hidden" name="proposal_id" value={id} />
            <PendingButton label={p.status === "send_failed" ? "Retry send" : "Send to client"} pendingLabel="Sending..."
              className="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-60" />
          </form>
          {p.status === "send_failed" && (
            <p className="text-sm text-gray-600">Retrying reuses the same idempotency key, so the client cannot receive the proposal twice.</p>
          )}
        </section>
      )}
      {progress.kind === "in_progress" && (
        <div role="status" className="rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          <strong>A send is in progress.</strong> This page does not update by itself; reload in a moment.
        </div>
      )}
      {progress.kind === "stale" && (
        <div role="alert" className="rounded border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
          {staleMessage(progress.minutes, isOwner && role === "salesperson")}
          {isOwner && role === "salesperson" && (
            <form action={sendProposal} className="mt-2">
              <input type="hidden" name="proposal_id" value={id} />
              <PendingButton label="Retry send" pendingLabel="Sending..." className="rounded bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-60" />
            </form>
          )}
        </div>
      )}
      {p.status === "sent" && (
        <div role="status" className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <strong>Sent to {sentVia.to ?? p.client_email} on {p.sent_at ? String(p.sent_at).slice(0, 10) : "(date unknown)"} via {sentVia.provider ?? "(unknown provider)"}.</strong>
          {sentVia.provider === "mailtrap" && (
            <div className="mt-1">Mailtrap sandbox: the email was captured in the Mailtrap inbox, not delivered to the client&apos;s mailbox.</div>
          )}
          {isOwner && baseUrl && <div className="mt-1 break-all">Client page: <a href={clientLink} className="underline">{clientLink}</a></div>}
        </div>
      )}

      {canEdit && sections.length > 0 && (
        <form action={submitProposal} className="flex flex-wrap items-center gap-3 rounded border border-gray-200 bg-white p-4">
          <input type="hidden" name="proposal_id" value={id} />
          <PendingButton label="Submit for approval" pendingLabel="Submitting..."
            className="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-60" />
          <span className="text-sm text-gray-600">
            Open gaps and unsupported numbers that are not dismissed block submission.
          </span>
        </form>
      )}

      <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-900">Intake</h2>
          {canEdit && <Link href={`/proposals/${id}/edit`} className="text-sm underline">Edit intake</Link>}
        </div>
        {intakeStale && (
          <p className="rounded border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
            Intake changed after generation; regenerate sections to apply it.
          </p>
        )}
        <dl className="space-y-3 text-sm">
          {INTAKE_FIELDS.map((f) => {
            const value = p[f.key] as string | null;
            return (
              <div key={f.key}>
                <dt className="font-medium text-gray-700">{f.label}</dt>
                <dd className="whitespace-pre-wrap text-gray-900">
                  {value || <span className="text-amber-700">Not provided</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900">Supporting material</h2>
        {(materials ?? []).length === 0 ? (
          <p className="text-sm text-gray-600">No supporting material yet.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {materials!.map((m) => (
              <li key={m.id} className="rounded bg-gray-50 p-3">
                <div className="font-medium text-gray-900">
                  {m.filename ?? "Pasted text"}
                  {m.size_bytes != null && <span className="ml-2 font-normal text-gray-600">{(m.size_bytes / 1024).toFixed(1)} KB</span>}
                </div>
                <p className="mt-1 text-gray-700">
                  {(m.extracted_text ?? "").slice(0, 200)}{(m.extracted_text ?? "").length > 200 ? "..." : ""}
                </p>
              </li>
            ))}
          </ul>
        )}

        {canAdd && (
          <form action={addMaterial} className="space-y-3 border-t border-gray-200 pt-3">
            <input type="hidden" name="proposal_id" value={id} />
            <label className="block text-sm font-medium text-gray-800">
              Paste notes or text
              <textarea name="pasted_text" rows={3} className={inputCls} />
            </label>
            <label className="block text-sm font-medium text-gray-800">
              Upload files (.txt, .md, .pdf; 3 files max in total, 4 MB each, about 4 MB per submit in total; {fileCount} used)
              <input name="files" type="file" multiple accept=".txt,.md,.pdf" className="mt-1 block w-full text-sm text-gray-900" />
            </label>
            <button type="submit" className="rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900">Add material</button>
          </form>
        )}
      </section>

      {sections.length === 0 ? (
        isOwner && ["draft", "changes_requested"].includes(p.status) ? (
          <form action={generateSections} className="rounded border border-gray-200 bg-white p-4">
            <input type="hidden" name="proposal_id" value={id} />
            <GenerateButton />
          </form>
        ) : (
          <p className="rounded border border-dashed border-gray-300 p-4 text-sm text-gray-600">
            No proposal text has been generated yet.
          </p>
        )
      ) : (
        <>
          {usedFallback && (
            <div role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <strong>Template draft, not AI-written.</strong> Claude could not produce a valid proposal
              {gen.failure_reason ? `: ${gen.failure_reason}` : ""}. The sections below were filled from the intake fields. You can still edit them.
            </div>
          )}
          {gen.materials_truncated && (
            <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              The supporting material was too long and was truncated before it was sent to Claude.
            </p>
          )}
          {!usedFallback && gen.model && (
            <p className="text-sm text-gray-600">Generated by <strong>{gen.model}</strong>.</p>
          )}

          <FindingsPanel proposalId={id} sections={sections} findings={findings} canEdit={canEdit} />

          {sections.map((x) => (
            <SectionCard key={x.section_key} proposalId={id} canEdit={canEdit} findings={findings}
              versions={allVersions.filter((v) => v.section_key === x.section_key)} />
          ))}
        </>
      )}

      <ActivityPanel
        proposalId={id}
        showLogLink={canOpenAdmin(role)}
        events={(activity ?? []).map((e) => ({ id: e.id, step: e.step, outcome: e.outcome, message: e.message, created_at: e.created_at, who: e.actor_id ? labels[e.actor_id as string] ?? null : null })) as ActivityEvent[]}
      />
    </main>
  );
}

export default function ProposalPage(props: PageProps<"/proposals/[id]">) {
  return (
    <Suspense fallback={<main className="p-8 text-gray-500">Loading...</main>}>
      <Detail params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
