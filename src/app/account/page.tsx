import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { PasswordForm } from "./form";

async function Content() {
  const { email, fullName, role } = await requireSession();
  return (
    <>
      <dl className="space-y-1 rounded border border-gray-200 bg-white p-4 text-sm text-gray-900">
        <div><dt className="inline font-medium text-gray-700">Email: </dt><dd className="inline">{email}</dd></div>
        <div><dt className="inline font-medium text-gray-700">Full name: </dt><dd className="inline">{fullName}</dd></div>
        <div><dt className="inline font-medium text-gray-700">Role: </dt><dd className="inline">{role ?? "unknown (no profile row)"}</dd></div>
      </dl>
      <PasswordForm />
    </>
  );
}

export default function AccountPage() {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Account</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}><Content /></Suspense>
    </main>
  );
}
