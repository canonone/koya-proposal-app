import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "../login/actions";

async function Account() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles").select("role").eq("id", user.id).single();

  return (
    <>
      <p className="text-gray-700">Signed in as <strong>{user.email}</strong></p>
      <p className="text-gray-700">Role: <strong>{profile?.role ?? "unknown (no profile row)"}</strong></p>
      <p className="text-gray-500">Proposal list coming in a later step.</p>
      <form action={signOut}>
        <button type="submit" className="rounded border border-gray-300 px-3 py-2 text-sm">Sign out</button>
      </form>
    </>
  );
}

export default function ProposalsPage() {
  return (
    <main className="mx-auto max-w-3xl p-8 space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Proposals</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}>
        <Account />
      </Suspense>
    </main>
  );
}
