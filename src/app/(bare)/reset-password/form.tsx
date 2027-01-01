"use client";

import { useActionState } from "react";
import { resetPassword, type ResetState } from "./actions";

export function ResetForm() {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPassword, {});
  const input = "mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900";
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form action={action} className="w-full max-w-sm space-y-4 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">Choose a new password</h1>
        <label className="block text-sm text-gray-700">New password (at least 12 characters)
          <input name="password" type="password" required minLength={12} autoComplete="new-password" className={input} />
        </label>
        <label className="block text-sm text-gray-700">Confirm new password
          <input name="confirm" type="password" required minLength={12} autoComplete="new-password" className={input} />
        </label>
        {state.error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        <button type="submit" disabled={pending} className="w-full rounded bg-gray-900 px-3 py-2 text-white disabled:opacity-60">
          {pending ? "Saving..." : "Update password"}
        </button>
      </form>
    </main>
  );
}
