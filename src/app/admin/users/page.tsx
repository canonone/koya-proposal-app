import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { canOpenAdmin, personLabel } from "@/lib/roles";
import { utcSeconds } from "@/lib/log/query";
import { CreateUserForm, ResetPasswordForm, RoleForm } from "./forms";

async function Content() {
  const { user, role } = await requireSession();
  // Enforced here as well as in every action: the page is admin only.
  if (!canOpenAdmin(role)) {
    return <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-amber-900">Only admins can manage users.</p>;
  }
  const db = createAdminClient();
  const [{ data: users, error }, { data: log, error: logErr }] = await Promise.all([
    db.from("profiles").select("id, email, full_name, role, created_at").order("created_at"),
    db.from("admin_log").select("id, actor_id, action, target_email, outcome, message, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  const byId = new Map((users ?? []).map((u) => [u.id as string, personLabel(u.full_name as string, u.email as string)]));

  return (
    <>
      <CreateUserForm />
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">Could not load users: {error.message}</p>}
      <table className="w-full border-collapse text-left text-sm">
        <thead><tr className="border-b border-gray-300 text-gray-700"><th className="py-2 pr-2">Email</th><th className="pr-2">Full name</th><th className="pr-2">Role</th><th className="pr-2">Created</th><th>Actions</th></tr></thead>
        <tbody>
          {(users ?? []).map((u) => (
            <tr key={u.id as string} className="border-b border-gray-200 align-top text-gray-900">
              <td className="py-2 pr-2 break-all">{u.email}</td>
              <td className="pr-2">{u.full_name}</td>
              <td className="pr-2">{u.role}</td>
              <td className="pr-2">{String(u.created_at).slice(0, 10)}</td>
              <td className="space-y-2 py-2">
                {u.id === user.id ? <span className="text-gray-600">This is you (use Account to change your password)</span> : (
                  <>
                    <RoleForm userId={u.id as string} current={u.role as string} />
                    <ResetPasswordForm userId={u.id as string} email={u.email as string} />
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="space-y-2">
        <h2 className="font-semibold text-gray-900">Recent admin actions (last 20)</h2>
        {logErr && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">Could not load the admin log: {logErr.message}</p>}
        {(log ?? []).length === 0 ? <p className="text-sm text-gray-600">Nothing yet.</p> : (
          <ul className="space-y-1 text-sm">
            {(log ?? []).map((l) => (
              <li key={l.id as string} className={l.outcome === "failure" ? "rounded bg-red-50 px-2 py-1 text-red-900" : "px-2 py-1 text-gray-900"}>
                <span className="text-gray-600">{utcSeconds(l.created_at as string)}</span>{" "}
                {byId.get(l.actor_id as string) ?? "(unknown)"} <strong>{l.action}</strong>{l.target_email ? ` on ${l.target_email}` : ""}
                {l.outcome === "failure" ? " (failed)" : ""}: {l.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function UsersPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Users</h1>
      <Suspense fallback={<p className="text-gray-500">Loading...</p>}><Content /></Suspense>
    </main>
  );
}
