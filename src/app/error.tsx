"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/Button";

// Shown when a page fails unexpectedly. It never shows a stack trace: only a short message and the digest,
// which matches the structured error line in the server log (see src/instrumentation.ts).
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error && typeof error === "object" && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center space-y-4 px-4 py-10 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-danger-50 text-danger-700"><TriangleAlert className="size-6" aria-hidden /></div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Something went wrong</h1>
      <p className="text-slate-700">
        The page could not be shown. Your saved work is not lost. Try again, and if it keeps happening, send this reference to whoever looks after the app.
      </p>
      {digest && <p className="rounded-control bg-slate-100 px-3 py-2 font-mono text-sm text-slate-800">Reference: {digest}</p>}
      <div className="flex flex-wrap justify-center gap-3">
        <Button type="button" onClick={() => retry()}>Try again</Button>
        <Link href="/proposals" className={buttonClass("secondary")}>Back to proposals</Link>
      </div>
    </main>
  );
}
