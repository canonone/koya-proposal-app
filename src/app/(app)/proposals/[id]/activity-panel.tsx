import Link from "next/link";
import { utcSeconds } from "@/lib/log/query";

export type ClientResponse = { acceptedAt: string | null; comments: { id: string; at: string; text: string }[] };

export type ActivityEvent = { id: string; step: string; outcome: string; message: string | null; created_at: string; who?: string | null };

/**
 * The last events of one proposal, collapsed by default. Everyone sees time, person, step, outcome and message;
 * the raw details (tokens, attempt log) and the full log are for admins only (`showLogLink`).
 */
export function ActivityPanel({ proposalId, events, showLogLink = false, clientResponse }: {
  proposalId: string; events: ActivityEvent[]; showLogLink?: boolean;
  /** What the client did on the public page. Shown first, and the panel opens when there is something to see. */
  clientResponse?: ClientResponse;
}) {
  const hasClient = !!clientResponse && (clientResponse.acceptedAt !== null || clientResponse.comments.length > 0);
  return (
    <details open={hasClient || undefined} className="group rounded-card border border-slate-200 bg-white shadow-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-slate-900 lg:px-5 [&::-webkit-details-marker]:hidden">
        <span>Activity ({events.length === 15 ? "last 15" : events.length})</span>
        <span aria-hidden className="text-slate-500 transition-transform group-open:rotate-180">&#9662;</span>
      </summary>
      <div className="border-t border-slate-100 p-4 lg:p-5">
        {hasClient && clientResponse && (
          <div className="mb-4 space-y-2 rounded-md border border-success-200 bg-success-50 p-3 text-sm text-slate-900" data-testid="client-response">
            <p className="font-semibold">Client response</p>
            {clientResponse.acceptedAt && <p>Client accepted on <span className="num">{utcSeconds(clientResponse.acceptedAt)}</span></p>}
            {clientResponse.comments.length > 0 && (
              <ul className="space-y-2">
                {clientResponse.comments.map((c) => (
                  <li key={c.id}>
                    <span className="num block text-xs text-slate-600">{utcSeconds(c.at)}</span>
                    {/* Plain text only: React escapes it, and line breaks are kept by CSS. */}
                    <span className="block whitespace-pre-wrap break-words">{c.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {events.length === 0 ? (
          <p className="text-sm text-slate-600">Nothing has been recorded yet.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {events.map((e) => (
              <li key={e.id} className={e.outcome === "failure" ? "rounded-md border border-danger-200 bg-danger-50 px-2.5 py-1.5 text-slate-900" : "rounded-md px-2.5 py-1.5 text-slate-800"}>
                <span className="num block text-xs text-slate-600">{utcSeconds(e.created_at)}{e.who ? ` · ${e.who}` : ""}</span>
                <strong>{e.step}</strong> {e.outcome === "failure" ? <strong className="text-danger-700">(failed)</strong> : null}: {e.message || "(no message)"}
              </li>
            ))}
          </ul>
        )}
        {showLogLink && <p className="mt-3 text-sm"><Link href={`/log?proposal=${proposalId}`} className="font-medium text-primary-700 hover:underline">Open the full log for this proposal</Link></p>}
      </div>
    </details>
  );
}
