"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <form action={action} className="w-full max-w-sm space-y-4 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-gray-900">Sign in</h1>
        <label className="block text-sm text-gray-700">
          Email
          <input name="email" type="email" required autoComplete="email"
            className="mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900" />
        </label>
        <label className="block text-sm text-gray-700">
          Password
          <input name="password" type="password" required autoComplete="current-password"
            className="mt-1 w-full rounded border border-gray-300 px-3 py-2 text-gray-900" />
        </label>
        {state.error && (
          <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
        )}
        <button type="submit" disabled={pending}
          className="w-full rounded bg-gray-900 px-3 py-2 text-white disabled:opacity-60">
          {pending ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
}
