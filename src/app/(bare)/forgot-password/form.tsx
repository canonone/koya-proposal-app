"use client";

import Link from "next/link";
import { useActionState } from "react";
import { forgotPassword, type ForgotState } from "./actions";

export function ForgotForm({ notice }: { notice: string | null }) {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotPassword, {});
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form action={action} className="w-full max-w-sm space-y-4 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">Forgot password</h1>
        {notice && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{notice}</p>}
        <p className="text-sm text-gray-600">Enter your email and we will send you a link to choose a new password.</p>
        <label className="block text-sm text-gray-700">
          Email
          <input name="email" type="email" required autoComplete="email"
            className="mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900" />
        </label>
        {state.message && (
          <p role="status" className={`rounded px-3 py-2 text-sm ${state.rateLimited ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>{state.message}</p>
        )}
        <button type="submit" disabled={pending} className="w-full rounded bg-gray-900 px-3 py-2 text-white disabled:opacity-60">
          {pending ? "Sending..." : "Send reset link"}
        </button>
        <p className="text-sm"><Link href="/login" className="text-gray-700 underline">Back to sign in</Link></p>
      </form>
    </main>
  );
}
