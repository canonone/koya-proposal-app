import ReactMarkdown from "react-markdown";
import { PendingButton } from "@/components/PendingButton";
import { MAX_INSTRUCTION, MAX_REASON } from "@/lib/sections/service";
import type { Finding } from "@/lib/generation/types";
import { dismissFindingAction, regenerateSectionAction, restoreSectionVersion, saveSectionEdit } from "./section-actions";

export type SectionVersion = {
  section_key: string; title: string; content: string; version: number; is_current: boolean;
  source: string; instruction: string | null; created_at: string;
};

const areaCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";
const summaryCls = "cursor-pointer select-none text-sm font-medium text-gray-800";
const SOURCE_LABEL: Record<string, string> = { generated: "generated", regenerated: "regenerated", manual: "edited by hand" };
const when = (iso: string) => iso.replace("T", " ").slice(0, 16) + " UTC";

export function SectionCard({ proposalId, versions, findings, canEdit }: {
  proposalId: string; versions: SectionVersion[]; findings: Finding[]; canEdit: boolean;
}) {
  const current = versions.find((v) => v.is_current)!;
  const earlier = versions.filter((v) => !v.is_current);
  const own = findings.filter((f) => f.section === current.section_key && f.type === "gap");
  return (
    <section id={`section-${current.section_key}`} className="rounded border border-gray-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">{current.title}</h2>
        <span className="text-xs text-gray-600">
          Version {current.version} &middot; {SOURCE_LABEL[current.source] ?? current.source}
          {current.instruction ? <> &middot; &ldquo;{current.instruction}&rdquo;</> : null}
        </span>
      </div>
      {own.length > 0 && <p className="mb-2 text-xs text-amber-800">Open gap: {own.map((g) => ("field" in g ? g.field : "")).join(", ")}</p>}
      <div className="space-y-3 text-gray-900 [&_h3]:mt-3 [&_h3]:font-semibold [&_ol]:ml-5 [&_ol]:list-decimal [&_ul]:ml-5 [&_ul]:list-disc">
        <ReactMarkdown>{current.content}</ReactMarkdown>
      </div>

      {canEdit && (
        <div className="mt-4 space-y-3 border-t border-gray-200 pt-3">
          <details>
            <summary className={summaryCls}>Edit</summary>
            <form action={saveSectionEdit} className="mt-2 space-y-2">
              <input type="hidden" name="proposal_id" value={proposalId} />
              <input type="hidden" name="section_key" value={current.section_key} />
              <label className="block text-sm text-gray-800">
                Markdown
                <textarea name="content" rows={12} defaultValue={current.content} className={`${areaCls} font-mono`} />
              </label>
              <PendingButton label="Save as new version" pendingLabel="Saving..." />
            </form>
          </details>

          <details>
            <summary className={summaryCls}>Regenerate this section</summary>
            <form action={regenerateSectionAction} className="mt-2 space-y-2">
              <input type="hidden" name="proposal_id" value={proposalId} />
              <input type="hidden" name="section_key" value={current.section_key} />
              <label className="block text-sm text-gray-800">
                Instruction (optional, up to {MAX_INSTRUCTION} characters), for example &ldquo;make it shorter&rdquo;
                <textarea name="instruction" rows={2} maxLength={MAX_INSTRUCTION} className={areaCls} />
              </label>
              <p className="text-xs text-gray-600">Only this section is rewritten. The other sections are not changed.</p>
              <PendingButton label="Regenerate" pendingLabel="Regenerating... up to a minute" />
            </form>
          </details>

          {earlier.length > 0 && (
            <details>
              <summary className={summaryCls}>Versions ({versions.length})</summary>
              <ul className="mt-2 space-y-2 text-sm">
                {versions.map((v) => (
                  <li key={v.version} className="flex flex-wrap items-start justify-between gap-2 rounded bg-gray-50 p-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-gray-900">
                        Version {v.version}{v.is_current ? " (current)" : ""} &middot; {SOURCE_LABEL[v.source] ?? v.source} &middot; {when(v.created_at)}
                      </div>
                      {v.instruction && <div className="text-gray-700">Instruction: {v.instruction}</div>}
                      <div className="truncate text-gray-600">{v.content.replace(/\s+/g, " ").slice(0, 140)}</div>
                    </div>
                    {!v.is_current && (
                      <form action={restoreSectionVersion}>
                        <input type="hidden" name="proposal_id" value={proposalId} />
                        <input type="hidden" name="section_key" value={current.section_key} />
                        <input type="hidden" name="version" value={v.version} />
                        <PendingButton label="Make current" pendingLabel="Switching..." />
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

const idOf = (f: Finding) => (f.type === "unsupported_number" ? f.value : f.field);

export function FindingsPanel({ proposalId, sections, findings, canEdit }: {
  proposalId: string; sections: { section_key: string; title: string }[]; findings: Finding[]; canEdit: boolean;
}) {
  const open = findings.filter((f) => f.type === "gap" || !f.dismissed);
  const openGaps = findings.filter((f) => f.type === "gap");
  return (
    <section className="space-y-2 rounded border border-gray-200 bg-white p-4">
      <h2 className="font-semibold text-gray-900">Gaps and warnings</h2>
      {findings.length === 0 ? (
        <p className="text-sm text-green-800">No open gaps and no unsupported numbers.</p>
      ) : (
        <div className="space-y-3 text-sm">
          {sections.filter((x) => findings.some((f) => f.section === x.section_key)).map((x) => (
            <div key={x.section_key}>
              <h3 className="font-medium text-gray-900">{x.title}</h3>
              <ul className="ml-5 list-disc space-y-1 text-gray-800">
                {findings.filter((f) => f.section === x.section_key).map((f, i) => (
                  <li key={i} className={f.type === "gap" ? "text-amber-900" : f.type === "other_placeholder" ? "text-gray-700" : "text-red-800"}>
                    <span className="font-medium">
                      {f.type === "gap" ? "Gap" : f.type === "other_placeholder" ? "Note (does not block)" : "Unsupported number"}:
                    </span>{" "}
                    {f.type !== "gap" && f.dismissed ? (
                      <span className="text-gray-500">
                        <s>{f.message}</s> Dismissed{f.dismissed.reason ? `: ${f.dismissed.reason}` : ""} ({when(f.dismissed.at)})
                      </span>
                    ) : (
                      <>
                        {f.message}
                        {f.type === "gap" && <span className="text-gray-600"> Edit the text to remove it; a gap cannot be dismissed.</span>}
                        {canEdit && f.type !== "gap" && (
                          <form action={dismissFindingAction} className="mt-1 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="proposal_id" value={proposalId} />
                            <input type="hidden" name="section" value={f.section} />
                            <input type="hidden" name="type" value={f.type} />
                            <input type="hidden" name="key" value={idOf(f)} />
                            <input name="reason" maxLength={MAX_REASON} required={f.type === "unsupported_number"}
                              placeholder={f.type === "unsupported_number" ? "Reason (required)" : "Reason (optional)"}
                              aria-label={f.type === "unsupported_number" ? "Reason for dismissing (required)" : "Reason for dismissing (optional)"}
                              className="rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900" />
                            <PendingButton label="Dismiss" pendingLabel="Dismissing..." className="rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 disabled:opacity-60" />
                          </form>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-gray-600">
            {openGaps.length} open gap{openGaps.length === 1 ? "" : "s"} and {open.length - openGaps.length} open warning{open.length - openGaps.length === 1 ? "" : "s"}.
            A proposal with open gaps, or with unsupported numbers that are not dismissed, cannot be submitted for approval.
          </p>
        </div>
      )}
    </section>
  );
}
