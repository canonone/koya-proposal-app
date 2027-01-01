import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { Alert } from "@/components/ui/Alert";
import { BackLink } from "@/components/ui/BackLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { IntakeForm } from "./form";

async function FormLoader() {
  const { role, fullName } = await requireSession();
  if (role !== "salesperson") {
    return <Alert tone="warning">Only salespeople can create proposals.</Alert>;
  }
  return <IntakeForm defaultSalesperson={fullName} />;
}

export default function NewProposalPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-5">
      <PageHeader back={<BackLink href="/proposals">Back to proposals</BackLink>} title="New proposal" description="Fields marked * are required." />
      <Suspense fallback={<div className="space-y-4"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>}>
        <FormLoader />
      </Suspense>
    </main>
  );
}
