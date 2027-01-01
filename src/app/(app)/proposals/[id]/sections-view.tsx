import clsx from "clsx";
import { AlertTriangle, ChevronDown, History, Pencil, RefreshCw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { PendingButton } from "@/components/PendingButton";
import { Badge } from "@/components/ui/Badge";
import { Field, Textarea, controlClass } from "@/components/ui/Field";
import { MAX_INSTRUCTION, MAX_REASON } from "@/lib/sections/service";
import type { Finding } from "@/lib/generation/types";
import { dismissFindingAction, regenerateSectionAction, restoreSectionVersion, saveSectionEdit } from "./section-actions";

export type SectionVersion = {
  section_key: string; title: string; content: string; version: number; is_current: boolean;
  source: string; instruction: string | null; created_at: string;
};

const SOURCE_LABEL: Record<string, string> = { generated: "generated", regenerated: "regenerated", manual: "edited by hand" };
const when = (iso: string) => iso.replace("T", " ").slice(0, 16) + " UTC";

/** One toolbar disclosure: a button-like summary; when open it takes the full row so its form has room. */
function Tool({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group rounded-control border border-slate-200 bg-white open:w-full open:basis-full open:border-primary-200 open:bg-primary-50/30">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 sm:min-h-9 [&::-webkit-details-marker]:hidden">
        {icon}{label}
        <ChevronDown className="ml-auto size-4 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-slate-200 p-3 sm:p-4">{children}</div>
    </details>
  );
}

export function SectionCard({ proposalId, versions, findings, canEdit }: {
  proposalId: string; versions: SectionVersion[]; findings: Finding[]; canEdit: boolean;
}) {
  const current = versions.find((v) => v.is_current)!;
  const earlier = versions.filter((v) => !v.is_current);
  const own = findings.filter((f) => f.section === current.section_key && f.type === "gap");
  return (
    <section id={`section-${current.section_key}`} className="scroll-mt-20 space-y-3 px-4 py-6 first:pt-5 sm:px-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{current.title}</h2>
        <span className="text-xs text-slate-600">
          Version <span className="num">{current.version}</span> &middot; {SOURCE_LABEL[current.source] ?? current.source}
          {current.instruction ? <> &middot; &ldquo;{current.instruction}&rdquo;</> : null}
        </span>
      </div>
      {own.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-warning-800">
          <AlertTriangle className="size-3.5" aria-hidden />Open gap: {own.map((g) => ("field" in g ? g.field : "")).join(", ")}
        </p>
      )}
      <div className="prose-doc"><ReactMarkdown>{current.content}</ReactMarkdown></div>

      {canEdit && (
        <div className="flex flex-wrap items-start gap-2 pt-2">
          <Tool label="Edit" icon={<Pencil className="size-4 text-slate-500" aria-hidden />}>
            <form action={saveSectionEdit} className="space-y-3">
              <input type="hidden" name="proposal_id" value={proposalId} />
              <input type="hidden" name="section_key" value={current.section_key} />
              <Field label="Markdown" htmlFor={`content-${current.section_key}`}>
                <Textarea id={`content-${current.section_key}`} name="content" rows={12} defaultValue={current.content} className="font-mono text-[13px]" />
              </Field>
              <PendingButton label="Save as new version" pendingLabel="Saving..." variant="primary" size="md" />
            </form>
          </Tool>

          <Tool label="Regenerate this section" icon={<RefreshCw className="size-4 text-slate-500" aria-hidden />}>
            <form action={regenerateSectionAction} className="space-y-3">
              <input type="hidden" name="proposal_id" value={proposalId} />
              <input type="hidden" name="section_key" value={current.section_key} />
              <Field label={<>Instruction (optional, up to {MAX_INSTRUCTION} characters), for example &ldquo;make it shorter&rdquo;</>} htmlFor={`instruction-${current.section_key}`}
                hint="Only this section is rewritten. The other sections are not changed.">
                <Textarea id={`instruction-${current.section_key}`} name="instruction" rows={2} maxLength={MAX_INSTRUCTION} className="min-h-16" />
              </Field>
              <PendingButton label="Regenerate" pendingLabel="Regenerating... up to a minute" variant="primary" size="md" />
            </form>
          </Tool>

          {earlier.length > 0 && (
            <Tool label={`Versions (${versions.length})`} icon={<History className="size-4 text-slate-500" aria-hidden />}>
              <ul className="space-y-2 text-sm">
                {versions.map((v) => (
                  <li key={v.version} className={clsx("flex flex-col gap-2 rounded-control border p-3 sm:flex-row sm:items-start sm:justify-between", v.is_current ? "border-primary-200 bg-primary-50/40" : "border-slate-200 bg-slate-50")}>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-medium text-slate-900">
                        Version <span className="num">{v.version}</span>{v.is_current ? " (current)" : ""} &middot; {SOURCE_LABEL[v.source] ?? v.source} &middot; <span className="num">{when(v.created_at)}</span>
                      </div>
                      {v.instruction && <div className="text-slate-700">Instruction: {v.instruction}</div>}
                      <div className="line-clamp-2 break-words text-slate-600">{v.content.replace(/\s+/g, " ").slice(0, 140)}</div>
                    </div>
                    {!v.is_current && (
                      <form action={restoreSectionVersion} className="shrink-0">
                        <input type="hidden" name="proposal_id" value={proposalId} />
                        <input type="hidden" name="section_key" value={current.section_key} />
                        <input type="hidden" name="version" value={v.version} />
                        <PendingButton label="Make current" pendingLabel="Switching..." className="w-full sm:w-auto" />
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </Tool>
          )}
        </div>
      )}
    </section>
  );
}

const idOf = (f: Finding) => (f.type === "unsupported_number" ? f.value : f.field);

/** Body of the "Gaps and warnings" panel (the page wraps it in a collapsible Panel). */
export function FindingsPanel({ proposalId, sections, findings, canEdit }: {
  proposalId: string; sections: { section_key: string; title: string }[]; findings: Finding[]; canEdit: boolean;
}) {
  const open = findings.filter((f) => f.type === "gap" || !f.dismissed);
  const openGaps = findings.filter((f) => f.type === "gap");
  if (findings.length === 0) return <p className="text-sm font-medium text-success-700">No open gaps and no unsupported numbers.</p>;
  return (
    <div className="space-y-4 text-sm">
      {sections.filter((x) => findings.some((f) => f.section === x.section_key)).map((x) => (
        <div key={x.section_key}>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">{x.title}</h3>
          <ul className="space-y-2">
            {findings.filter((f) => f.section === x.section_key).map((f, i) => (
              <li key={i} className={clsx("rounded-control border p-2.5",
                f.type === "gap" ? "border-warning-200 bg-warning-50" : f.type === "other_placeholder" ? "border-slate-200 bg-slate-50" : "border-danger-200 bg-danger-50")}>
                <Badge tone={f.type === "gap" ? "warning" : f.type === "other_placeholder" ? "neutral" : "danger"}>
                  {f.type === "gap" ? "Gap" : f.type === "other_placeholder" ? "Note (does not block)" : "Unsupported number"}
                </Badge>{" "}
                {f.type !== "gap" && f.dismissed ? (
                  <span className="text-slate-600">
                    <s>{f.message}</s> Dismissed{f.dismissed.reason ? `: ${f.dismissed.reason}` : ""} ({when(f.dismissed.at)})
                  </span>
                ) : (
                  <>
                    <span className="text-slate-900">{f.message}</span>
                    {f.type === "gap" && <span className="text-slate-600"> Edit the text to remove it; a gap cannot be dismissed.</span>}
                    {canEdit && f.type !== "gap" && (
                      <form action={dismissFindingAction} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input type="hidden" name="proposal_id" value={proposalId} />
                        <input type="hidden" name="section" value={f.section} />
                        <input type="hidden" name="type" value={f.type} />
                        <input type="hidden" name="key" value={idOf(f)} />
                        <input name="reason" maxLength={MAX_REASON} required={f.type === "unsupported_number"}
                          placeholder={f.type === "unsupported_number" ? "Reason (required)" : "Reason (optional)"}
                          aria-label={f.type === "unsupported_number" ? "Reason for dismissing (required)" : "Reason for dismissing (optional)"}
                          className={clsx(controlClass(), "sm:min-h-8 sm:py-1 sm:flex-1")} />
                        <PendingButton label="Dismiss" pendingLabel="Dismissing..." />
                      </form>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="text-xs text-slate-600">
        {openGaps.length} open gap{openGaps.length === 1 ? "" : "s"} and {open.length - openGaps.length} open warning{open.length - openGaps.length === 1 ? "" : "s"}.
        A proposal with open gaps, or with unsupported numbers that are not dismissed, cannot be submitted for approval.
      </p>
    </div>
  );
}
