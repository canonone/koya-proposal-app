import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { StatusBadge } from "@/components/StatusBadge";
import { INTAKE_FIELDS } from "@/lib/validation/intake";
import ReactMarkdown from "react-markdown";
import { addMaterial } from "./actions";
import { generateSections } from "./generate-action";
import { GenerateButton } from "./generate-button";
import { FALLBACK_LABEL } from "@/lib/generation/template";
import { SECTION_KEYS, type Finding } from "@/lib/generation/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const inputCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";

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
  searchParams: Promise<{ notice?: string }>;
}) {
  const { id } = await params;
  const { notice } = await searchParams;
  const { supabase, user } = await requireSession();
  if (!UUID_RE.test(id)) return <NotFound />;

  // RLS: a salesperson gets only their own row, an approver any row.
  const { data: p } = await supabase.from("proposals").select("*").eq("id", id).maybeSingle();
  if (!p) return <NotFound />;
  const { data: materials } = await supabase
    .from("proposal_materials").select("id, filename, size_bytes, extracted_text, created_at")
    .eq("proposal_id", id).order("created_at");

  const { data: sectionRows } = await supabase
    .from("proposal_sections").select("section_key, title, content, version")
    .eq("proposal_id", id).eq("is_current", true);
  const sections = SECTION_KEYS.flatMap((k) => sectionRows?.filter((r) => r.section_key === k) ?? []);
  const { data: genEvent } = await supabase
    .from("proposal_events").select("outcome, details")
    .eq("proposal_id", id).eq("step", "generate").eq("outcome", "success")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const gen = (genEvent?.details ?? {}) as {
    model?: string; used_fallback?: boolean; failure_reason?: string; materials_truncated?: boolean;
  };
  const findings = ((p.gaps ?? []) as Finding[]);
  const usedFallback = sections.some((x) => x.content.startsWith(FALLBACK_LABEL));
  const isOwner = p.created_by === user.id;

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
        <div role="status" className="whitespace-pre-line rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {notice}
        </div>
      )}
      {err && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <strong>Failed at step &ldquo;{err.step ?? "unknown"}&rdquo;{err.at ? ` (${err.at})` : ""}:</strong> {err.message}
        </div>
      )}

      <section className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900">Intake</h2>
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
              Upload files (.txt, .md, .pdf; 3 files max in total, 5 MB each; {fileCount} used)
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

          <section className="space-y-2 rounded border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Gaps and warnings</h2>
            {findings.length === 0 ? (
              <p className="text-sm text-green-800">No open gaps and no unsupported numbers.</p>
            ) : (
              <div className="space-y-3 text-sm">
                {sections.filter((x) => findings.some((f) => f.section === x.section_key)).map((x) => (
                  <div key={x.section_key}>
                    <h3 className="font-medium text-gray-900">{x.title}</h3>
                    <ul className="ml-5 list-disc text-gray-800">
                      {findings.filter((f) => f.section === x.section_key).map((f, i) => (
                        <li key={i} className={f.type === "gap" ? "text-amber-900" : f.type === "other_placeholder" ? "text-gray-700" : "text-red-800"}>
                          <span className="font-medium">
                            {f.type === "gap" ? "Gap" : f.type === "other_placeholder" ? "Note (does not block)" : "Unsupported number"}:
                          </span> {f.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="text-gray-600">A proposal with open gaps cannot be submitted for approval (step 5). Notes marked &ldquo;does not block&rdquo; can be dismissed.</p>
              </div>
            )}
          </section>

          {sections.map((x) => (
            <section key={x.section_key} className="rounded border border-gray-200 bg-white p-4">
              <h2 className="mb-2 text-lg font-semibold text-gray-900">{x.title}</h2>
              <div className="space-y-3 text-gray-900 [&_h3]:mt-3 [&_h3]:font-semibold [&_ol]:ml-5 [&_ol]:list-decimal [&_ul]:ml-5 [&_ul]:list-disc">
                <ReactMarkdown>{x.content}</ReactMarkdown>
              </div>
            </section>
          ))}
        </>
      )}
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
