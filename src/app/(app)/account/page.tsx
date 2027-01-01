import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { RoleBadge } from "@/components/ui/Badge";
import { Section } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { PasswordForm } from "./form";

async function Content() {
  const { email, fullName, role } = await requireSession();
  return (
    <>
      <Section title="Profile">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div><dt className="text-xs font-medium text-slate-600">Email</dt><dd className="mt-0.5 break-all text-slate-900">{email}</dd></div>
          <div><dt className="text-xs font-medium text-slate-600">Full name</dt><dd className="mt-0.5 text-slate-900">{fullName}</dd></div>
          <div><dt className="text-xs font-medium text-slate-600">Role</dt><dd className="mt-0.5"><RoleBadge role={role} /><span className="sr-only"> {role ?? "unknown (no profile row)"}</span></dd></div>
        </dl>
      </Section>
      <PasswordForm />
    </>
  );
}

export default function AccountPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Account" description="Your profile and password." />
      <Suspense fallback={<div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-56" /></div>}><Content /></Suspense>
    </main>
  );
}
