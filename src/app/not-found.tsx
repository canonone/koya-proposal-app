import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold text-gray-900">Page not found</h1>
      <p className="text-gray-700">That page does not exist, or you may not have access to it.</p>
      <Link href="/proposals" className="inline-block rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900">Back to proposals</Link>
    </main>
  );
}
