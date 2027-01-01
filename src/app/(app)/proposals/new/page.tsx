import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { IntakeForm } from "./form";

async function FormLoader() {
  const { role, fullName } = await requireSession();
  if (role !== "salesperson") {
    return <p className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">Only salespeople can create proposals.</p>;
  }
  return <IntakeForm defaultSalesperson={fullName} />;
}

export default function NewProposalPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <Link href="/proposals" className="text-sm text-gray-600 underline">&larr; Back to proposals</Link>
      <h1 className="text-2xl font-semibold text-gray-900">New proposal</h1>
      <p className="text-sm text-gray-600">Fields marked * are required.</p>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <FormLoader />
      </Suspense>
    </main>
  );
}
