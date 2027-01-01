"use client";

import Link from "next/link";

// Shown when a page fails unexpectedly. It never shows a stack trace: only a short message and the digest,
// which matches the structured error line in the server log (see src/instrumentation.ts).
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error && typeof error === "object" && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Something went wrong</h1>
      <p className="text-gray-700">
        The page could not be shown. Your saved work is not lost. Try again, and if it keeps happening, send this reference to whoever looks after the app.
      </p>
      {digest && <p className="rounded bg-gray-100 p-2 font-mono text-sm text-gray-800">Reference: {digest}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={() => retry()} className="rounded bg-gray-900 px-4 py-2 text-sm text-white">Try again</button>
        <Link href="/proposals" className="rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900">Back to proposals</Link>
      </div>
    </main>
  );
}
