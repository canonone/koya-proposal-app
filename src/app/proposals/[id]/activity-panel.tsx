import Link from "next/link";
import { utcSeconds } from "@/lib/log/query";

export type ActivityEvent = { id: string; step: string; outcome: string; message: string | null; created_at: string };

/** The last events of one proposal, collapsed by default, with a link to the full log for it. */
export function ActivityPanel({ proposalId, events }: { proposalId: string; events: ActivityEvent[] }) {
  return (
    <details className="rounded border border-gray-200 bg-white p-4">
      <summary className="cursor-pointer font-semibold text-gray-900">Activity ({events.length === 15 ? "last 15" : events.length})</summary>
      {events.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">Nothing has been recorded yet.</p>
      ) : (
        <ul className="mt-3 space-y-1 text-sm">
          {events.map((e) => (
            <li key={e.id} className={e.outcome === "failure" ? "rounded bg-red-50 px-2 py-1 text-red-900" : "px-2 py-1 text-gray-900"}>
              <span className="text-gray-600">{utcSeconds(e.created_at)}</span>{" "}
              <strong>{e.step}</strong> {e.outcome === "failure" ? <strong>(failed)</strong> : null}: {e.message || "(no message)"}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm"><Link href={`/log?proposal=${proposalId}`} className="underline">Open the full log for this proposal</Link></p>
    </details>
  );
}
