import { Suspense } from "react";
import { requireSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { canOpenAdmin, personLabel } from "@/lib/roles";
import { utcSeconds } from "@/lib/log/query";
import { Alert } from "@/components/ui/Alert";
import { RoleBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/Table";
import { CreateUserForm, ResetPasswordForm, RoleForm } from "./forms";

async function Content() {
  const { user, role } = await requireSession();
  // Enforced here as well as in every action: the page is admin only.
  if (!canOpenAdmin(role)) {
    return <Alert tone="warning">Only admins can manage users.</Alert>;
  }
  const db = createAdminClient();
  const [{ data: users, error }, { data: log, error: logErr }] = await Promise.all([
    db.from("profiles").select("id, email, full_name, role, created_at").order("created_at"),
    db.from("admin_log").select("id, actor_id, action, target_email, outcome, message, created_at").order("created_at", { ascending: false }).limit(20),
  ]);
  const byId = new Map((users ?? []).map((u) => [u.id as string, personLabel(u.full_name as string, u.email as string)]));

  return (
    <div className="space-y-5">
      <CreateUserForm />
      {error && <Alert tone="error" title="Could not load users">{error.message}</Alert>}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">People</h2>
        <TableWrap className="hidden md:block">
          <Table>
            <THead><tr><TH>Email</TH><TH>Full name</TH><TH>Role</TH><TH>Created</TH><TH>Actions</TH></tr></THead>
            <tbody>
              {(users ?? []).map((u) => (
                <TR key={u.id as string}>
                  <TD className="break-all">{u.email}</TD>
                  <TD>{u.full_name}</TD>
                  <TD><RoleBadge role={u.role as string} /></TD>
                  <TD className="num whitespace-nowrap text-slate-600">{String(u.created_at).slice(0, 10)}</TD>
                  <TD className="min-w-72 space-y-2">
                    {u.id === user.id ? <span className="text-slate-600">This is you (use Account to change your password)</span> : (
                      <>
                        <RoleForm userId={u.id as string} current={u.role as string} />
                        <ResetPasswordForm userId={u.id as string} email={u.email as string} />
                      </>
                    )}
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        <ul className="space-y-3 md:hidden">
          {(users ?? []).map((u) => (
            <li key={u.id as string}>
              <Card className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="font-medium text-slate-900">{u.full_name}</p><p className="break-all text-sm text-slate-600">{u.email}</p></div>
                  <RoleBadge role={u.role as string} />
                </div>
                <p className="num text-xs text-slate-600">Created {String(u.created_at).slice(0, 10)}</p>
                {u.id === user.id ? <p className="text-sm text-slate-600">This is you (use Account to change your password)</p> : (
                  <div className="space-y-2">
                    <RoleForm userId={u.id as string} current={u.role as string} />
                    <ResetPasswordForm userId={u.id as string} email={u.email as string} />
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Recent admin actions (last 20)</h2>
        {logErr && <Alert tone="error" title="Could not load the admin log">{logErr.message}</Alert>}
        {(log ?? []).length === 0 ? <p className="text-sm text-slate-600">Nothing yet.</p> : (
          <Card className="divide-y divide-slate-100">
            {(log ?? []).map((l) => (
              <p key={l.id as string} className={`px-4 py-2.5 text-sm ${l.outcome === "failure" ? "bg-danger-50/70 text-slate-900" : "text-slate-800"}`}>
                <span className="num block text-xs text-slate-600">{utcSeconds(l.created_at as string)}</span>
                {byId.get(l.actor_id as string) ?? "(unknown)"} <strong>{l.action}</strong>{l.target_email ? ` on ${l.target_email}` : ""}
                {l.outcome === "failure" ? <strong className="text-danger-700"> (failed)</strong> : ""}: {l.message}
              </p>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

export default function UsersPage() {
  return (
    <main className="space-y-5">
      <PageHeader title="Users" description="Create accounts, change roles and reset passwords. Every action is logged." />
      <Suspense fallback={<div className="space-y-3"><Skeleton className="h-64" /><Skeleton className="h-48" /></div>}><Content /></Suspense>
    </main>
  );
}
