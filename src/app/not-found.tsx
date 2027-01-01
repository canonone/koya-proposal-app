import Link from "next/link";
import { SearchX } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center space-y-4 px-4 py-10 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-primary-50 text-primary-600"><SearchX className="size-6" aria-hidden /></div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Page not found</h1>
      <p className="text-slate-700">That page does not exist, or you may not have access to it.</p>
      <Link href="/proposals" className={buttonClass("secondary")}>Back to proposals</Link>
    </main>
  );
}
