"use client";

import { useActionState } from "react";
import { changePassword, type AccountState } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(changePassword, {});
  const input = "mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900";
  return (
    <form action={action} className="space-y-3 rounded border border-gray-200 bg-white p-4">
      <h2 className="font-semibold text-gray-900">Change password</h2>
      <label className="block text-sm text-gray-700">New password (at least 12 characters)
        <input name="password" type="password" required minLength={12} autoComplete="new-password" className={input} />
      </label>
      <label className="block text-sm text-gray-700">Confirm new password
        <input name="confirm" type="password" required minLength={12} autoComplete="new-password" className={input} />
      </label>
      {state.error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state.ok && <p role="status" className="rounded bg-green-50 px-3 py-2 text-sm text-green-800">{state.ok}</p>}
      <button type="submit" disabled={pending} className="rounded bg-gray-900 px-4 py-2 text-white disabled:opacity-60">{pending ? "Saving..." : "Change password"}</button>
    </form>
  );
}
