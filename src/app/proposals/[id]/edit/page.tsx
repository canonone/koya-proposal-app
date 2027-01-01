import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { IntakeForm } from "../../new/form";
import { updateIntakeAction } from "./actions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEYS = ["client_name", "client_email", "company_name", "date_of_call", "salesperson_name", "client_needs_summary",
  "project_scope", "goals_and_objectives", "recommended_services", "proposed_timeline", "estimated_pricing"];

async function Loader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, role, fullName } = await requireSession();
  const { data: p } = UUID_RE.test(id)
    ? await supabase.from("proposals").select("*").eq("id", id).maybeSingle()
    : { data: null };
  if (!p) return <p className="text-gray-700">Proposal not found, or you do not have access to it.</p>;
  if (p.created_by !== user.id || role !== "salesperson") {
    return <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">Only the salesperson who owns this proposal can edit its intake.</p>;
  }
  if (!["draft", "changes_requested", "approved"].includes(p.status)) {
    return <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">This proposal is &ldquo;{String(p.status).replace(/_/g, " ")}&rdquo; and cannot be changed now.</p>;
  }
  const initial = Object.fromEntries(KEYS.map((k) => [k, (p[k] as string | null) ?? ""]));
  return (
    <div className="space-y-4">
      {p.status === "approved" && (
        <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This proposal is approved. Saving changes will clear the approval and return it to draft.
        </p>
      )}
      <p className="text-sm text-gray-600">Saving does not change the generated sections. Regenerate them afterwards to apply your changes.</p>
      <IntakeForm defaultSalesperson={fullName} formAction={updateIntakeAction} initialValues={initial}
        hidden={{ proposal_id: id }} submitLabel="Save intake" withMaterials={false} />
    </div>
  );
}

export default function EditIntakePage(props: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <BackLink params={props.params} />
      </Suspense>
      <h1 className="text-2xl font-semibold text-gray-900">Edit intake</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Loader params={props.params} />
      </Suspense>
    </main>
  );
}

async function BackLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Link href={`/proposals/${id}`} className="text-sm text-gray-600 underline">&larr; Back to the proposal</Link>;
}
