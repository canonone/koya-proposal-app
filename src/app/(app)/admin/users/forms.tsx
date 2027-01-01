"use client";

import { useActionState, useState } from "react";
import { Wand2 } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { generatePassword } from "@/lib/auth/password";
import { ROLES } from "@/lib/roles";
import { createUser, resetPassword, updateRole, type UserActionState } from "./actions";

function Result({ state }: { state: UserActionState }) {
  return (
    <>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.ok}</Alert>}
      {state.shownPassword && (
        <Alert tone="warning">Temporary password (shown once): <code className="break-all rounded bg-white px-1.5 py-0.5 font-mono font-semibold">{state.shownPassword}</code></Alert>
      )}
      {(state.warnings ?? []).map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
    </>
  );
}

/** Password input with a Generate button that fills in a random one (16 characters, Web Crypto). */
function PasswordField({ error, name = "password", id }: { error?: string; name?: string; id: string }) {
  const [value, setValue] = useState("");
  return (
    <Field label="Temporary password (at least 12 characters)" htmlFor={id} error={error}>
      <div className="flex gap-2">
        <Input id={id} name={name} type="text" required minLength={12} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} invalid={!!error} className="font-mono" />
        <Button type="button" variant="secondary" onClick={() => setValue(generatePassword())} icon={<Wand2 className="size-4" aria-hidden />} className="shrink-0">Generate</Button>
      </div>
    </Field>
  );
}

export function CreateUserForm() {
  const [state, action, pending] = useActionState<UserActionState, FormData>(createUser, {});
  const fe = state.fieldErrors ?? {};
  return (
    <Section title="Create a user" description="The person signs in with this email and the temporary password, then changes it on the Account page.">
      <form action={action} key={state.ok ? "done" : "editing"} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" htmlFor="new-email" error={fe.email}>
            <Input id="new-email" name="email" type="email" required defaultValue={state.values?.email} invalid={!!fe.email} />
          </Field>
          <Field label="Full name" htmlFor="new-name" error={fe.fullName}>
            <Input id="new-name" name="full_name" required defaultValue={state.values?.fullName} invalid={!!fe.fullName} />
          </Field>
          <Field label="Role" htmlFor="new-role" error={fe.role}>
            <Select id="new-role" name="role" defaultValue={state.values?.role || "salesperson"} invalid={!!fe.role}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
          </Field>
          <PasswordField id="new-password" error={fe.password} />
        </div>
        <Result state={state} />
        <Button type="submit" loading={pending}>{pending ? "Creating..." : "Create user"}</Button>
      </form>
    </Section>
  );
}

export function RoleForm({ userId, current }: { userId: string; current: string }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(updateRole, {});
  return (
    <div className="space-y-2">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="user_id" value={userId} />
        <Select name="role" defaultValue={current} aria-label="Role" className="w-auto min-w-36 sm:min-h-8 sm:py-1">
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </Select>
        <Button type="submit" variant="secondary" size="sm" loading={pending}>Change role</Button>
      </form>
      <Result state={state} />
    </div>
  );
}

export function ResetPasswordForm({ userId, email }: { userId: string; email: string }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(resetPassword, {});
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary-700 hover:underline sm:min-h-8">Reset password</summary>
      <form action={action} className="mt-2 space-y-3 rounded-control border border-slate-200 bg-slate-50 p-3" aria-label={`Reset password for ${email}`}>
        <input type="hidden" name="user_id" value={userId} />
        <PasswordField id={`reset-${userId}`} error={state.fieldErrors?.password} />
        <Result state={state} />
        <Button type="submit" variant="secondary" size="sm" loading={pending}>Set new password</Button>
      </form>
    </details>
  );
}
