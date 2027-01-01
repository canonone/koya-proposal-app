import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Alert } from "@/components/ui/Alert";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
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
  if (!p) return <Alert tone="info">Proposal not found, or you do not have access to it.</Alert>;
  if (p.created_by !== user.id || role !== "salesperson") {
    return <Alert tone="warning">Only the salesperson who owns this proposal can edit its intake.</Alert>;
  }
  if (!["draft", "changes_requested", "approved"].includes(p.status)) {
    return <Alert tone="warning">This proposal is &ldquo;{String(p.status).replace(/_/g, " ")}&rdquo; and cannot be changed now.</Alert>;
  }
  const initial = Object.fromEntries(KEYS.map((k) => [k, (p[k] as string | null) ?? ""]));
  return (
    <div className="space-y-4">
      {p.status === "approved" && (
        <Alert tone="warning">This proposal is approved. Saving changes will clear the approval and return it to draft.</Alert>
      )}
      <p className="text-sm text-slate-600">Saving does not change the generated sections. Regenerate them afterwards to apply your changes.</p>
      <IntakeForm defaultSalesperson={fullName} formAction={updateIntakeAction} initialValues={initial}
        hidden={{ proposal_id: id }} submitLabel="Save intake" withMaterials={false} />
    </div>
  );
}

export default function EditIntakePage(props: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto max-w-3xl space-y-5">
      <Suspense fallback={<Skeleton className="h-5 w-40" />}>
        <BackLink params={props.params} />
      </Suspense>
      <PageHeader title="Edit intake" />
      <Suspense fallback={<div className="space-y-4"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>}>
        <Loader params={props.params} />
      </Suspense>
    </main>
  );
}

async function BackLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Link href={`/proposals/${id}`} className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" aria-hidden />Back to the proposal</Link>;
}
