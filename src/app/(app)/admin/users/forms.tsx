"use client";

import { useActionState, useState } from "react";
import { generatePassword } from "@/lib/auth/password";
import { ROLES } from "@/lib/roles";
import { createUser, resetPassword, updateRole, type UserActionState } from "./actions";

const input = "mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900";

function Result({ state }: { state: UserActionState }) {
  return (
    <>
      {state.error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state.ok && <p role="status" className="rounded bg-green-50 px-3 py-2 text-sm text-green-800">{state.ok}</p>}
      {state.shownPassword && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Temporary password (shown once): <code className="font-mono font-semibold">{state.shownPassword}</code>
        </p>
      )}
      {(state.warnings ?? []).map((w) => <p key={w} role="alert" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">{w}</p>)}
    </>
  );
}

/** Password input with a Generate button that fills in a random one (16 characters, Web Crypto). */
function PasswordField({ error, name = "password" }: { error?: string; name?: string }) {
  const [value, setValue] = useState("");
  return (
    <div>
      <label className="block text-sm text-gray-700">Temporary password (at least 12 characters)
        <div className="flex gap-2">
          <input name={name} type="text" required minLength={12} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} className={`${input} font-mono`} />
          <button type="button" onClick={() => setValue(generatePassword())} className="mt-1 whitespace-nowrap rounded border border-gray-300 px-3 py-2 text-sm text-gray-900">Generate</button>
        </div>
      </label>
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function CreateUserForm() {
  const [state, action, pending] = useActionState<UserActionState, FormData>(createUser, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} key={state.ok ? "done" : "editing"} className="space-y-3 rounded border border-gray-200 bg-white p-4">
      <h2 className="font-semibold text-gray-900">Create a user</h2>
      <label className="block text-sm text-gray-700">Email
        <input name="email" type="email" required defaultValue={state.values?.email} className={input} />
        {fe.email && <span className="text-red-700">{fe.email}</span>}
      </label>
      <label className="block text-sm text-gray-700">Full name
        <input name="full_name" required defaultValue={state.values?.fullName} className={input} />
        {fe.fullName && <span className="text-red-700">{fe.fullName}</span>}
      </label>
      <label className="block text-sm text-gray-700">Role
        <select name="role" defaultValue={state.values?.role || "salesperson"} className={input}>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {fe.role && <span className="text-red-700">{fe.role}</span>}
      </label>
      <PasswordField error={fe.password} />
      <Result state={state} />
      <button type="submit" disabled={pending} className="rounded bg-gray-900 px-4 py-2 text-white disabled:opacity-60">{pending ? "Creating..." : "Create user"}</button>
    </form>
  );
}

export function RoleForm({ userId, current }: { userId: string; current: string }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(updateRole, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="user_id" value={userId} />
      <select name="role" defaultValue={current} aria-label="Role" className="rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900">
        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <button type="submit" disabled={pending} className="rounded border border-gray-300 px-2 py-1 text-sm text-gray-900 disabled:opacity-60">Change role</button>
      <Result state={state} />
    </form>
  );
}

export function ResetPasswordForm({ userId, email }: { userId: string; email: string }) {
  const [state, action, pending] = useActionState<UserActionState, FormData>(resetPassword, {});
  return (
    <details>
      <summary className="cursor-pointer text-sm text-gray-900 underline">Reset password</summary>
      <form action={action} className="mt-2 space-y-2" aria-label={`Reset password for ${email}`}>
        <input type="hidden" name="user_id" value={userId} />
        <PasswordField error={state.fieldErrors?.password} />
        <Result state={state} />
        <button type="submit" disabled={pending} className="rounded border border-gray-300 px-2 py-1 text-sm text-gray-900 disabled:opacity-60">Set new password</button>
      </form>
    </details>
  );
}
