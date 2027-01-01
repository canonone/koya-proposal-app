import { Suspense } from "react";
import type { Metadata } from "next";
import ReactMarkdown from "react-markdown";
import { createDeliveryStore } from "@/lib/delivery/store";
import { loadClientPage, type ClientPage } from "@/lib/delivery/client-page";
import { loadReplyState } from "@/lib/delivery/client-reply";
import { createReplyStore } from "@/lib/delivery/reply-store";
import { CalendarDays, UserRound } from "lucide-react";
import { Brand } from "@/components/shell/Brand";
import { PrintButton } from "./print-button";
import { ReplyForm } from "./reply-form";
import { UnlockForm } from "./unlock-form";
import { cookies } from "next/headers";
import { getLinkSecret } from "@/lib/delivery/link-secret";
import { resolveGate, UNLOCK_COOKIE } from "@/lib/delivery/link-code";

// The reply action sends an email to the salesperson (after the response), so allow the full serverless time.
export const maxDuration = 60;

// Public page, no sign-in. Never indexed.
export const metadata: Metadata = {
  title: "Proposal",
  robots: { index: false, follow: false, nocache: true },
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const formatLongDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 print:bg-white">
      {/* Slim brand band. Hidden when printing: the PDF is just the document. */}
      <div className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex h-12 max-w-3xl items-center px-4 sm:px-6"><Brand /></div>
      </div>
      <main className="mx-auto max-w-3xl px-4 py-6 text-slate-900 sm:px-6 sm:py-10 print:max-w-none print:p-0">
        {children}
      </main>
      <footer className="mx-auto max-w-3xl px-4 pb-10 text-center text-xs text-slate-500 sm:px-6 print:hidden">
        Prepared with Koya Proposals. This page is private to you; please do not forward the link.
      </footer>
    </div>
  );
}

function Notice({ title, children, alert }: { title: string; children: React.ReactNode; alert?: boolean }) {
  return (
    <div className="rounded-card border border-slate-200 bg-white p-6 text-center shadow-card sm:p-10">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p role={alert ? "alert" : undefined} className="mx-auto mt-2 max-w-md text-slate-700">{children}</p>
    </div>
  );
}

async function Proposal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Access code (when LINK_CODE_SECRET is set): nothing from the proposal is loaded or rendered until the cookie is valid.
  // An unknown or unavailable link never reaches the form: it gets the normal "not available" notice below.
  let gate: "open" | "locked" | "error" = "open";
  try {
    gate = await resolveGate(createDeliveryStore(), getLinkSecret(), token, (await cookies()).get(UNLOCK_COOKIE)?.value);
  } catch (e) {
    // Fail closed: if the code cannot be checked while the feature is on, do not show the proposal.
    console.error(JSON.stringify({ level: "error", event: "client_page_gate_failed", message: e instanceof Error ? e.message : String(e) }));
    gate = "error";
  }
  if (gate === "locked") return <Shell><UnlockForm token={token} /></Shell>;
  if (gate === "error") return <Shell><Notice title="This proposal could not be displayed" alert>The proposal could not be loaded right now. Please try again later.</Notice></Shell>;
  let page: ClientPage;
  try {
    page = await loadClientPage(createDeliveryStore(), token);
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "client_page_failed", message: e instanceof Error ? e.message : String(e) }));
    page = { kind: "error", message: "This proposal could not be displayed because of a problem on our side. Please contact Koya Talent." };
  }

  if (page.kind === "unavailable") {
    return (
      <Shell>
        <Notice title="This proposal is not available">The link may be wrong, or the proposal is not ready to be viewed.</Notice>
      </Shell>
    );
  }
  if (page.kind === "error") {
    return (
      <Shell>
        <Notice title="This proposal could not be displayed" alert>{page.message}</Notice>
      </Shell>
    );
  }
  // Accept and comment are offered only while the proposal is "sent". A failure here hides the form; it never hides the proposal.
  let reply: Awaited<ReturnType<typeof loadReplyState>> | null = null;
  try {
    reply = await loadReplyState(createReplyStore(), token);
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "client_reply_state_failed", message: e instanceof Error ? e.message : String(e) }));
  }
  return (
    <Shell>
      <article className="rounded-card border border-slate-200 bg-white shadow-card print:rounded-none print:border-0 print:shadow-none">
        <header className="space-y-3 border-b border-slate-200 px-5 pb-6 pt-7 sm:px-10 sm:pt-10 print:px-0 print:pt-0">
          <h1 className="text-balance text-3xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl">{page.title}</h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5"><UserRound className="size-4 text-slate-400 print:hidden" aria-hidden />{page.preparedBy}</span>
            <span className="num inline-flex items-center gap-1.5"><CalendarDays className="size-4 text-slate-400 print:hidden" aria-hidden />{page.date}</span>
          </p>
          <div className="pt-1 print:hidden"><PrintButton /></div>
        </header>
        <div className="divide-y divide-slate-100 px-5 sm:px-10 print:divide-y-0 print:px-0">
          {page.sections.map((s) => (
            <section key={s.key} className="break-inside-avoid-page py-7 first:pt-7 print:py-4">
              <h2 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">{s.title}</h2>
              <div className="prose-doc"><ReactMarkdown>{s.content}</ReactMarkdown></div>
            </section>
          ))}
        </div>
      </article>
      {reply?.canReply && (
        <ReplyForm token={token} accepted={reply.accepted} acceptedOn={reply.acceptedAt ? formatLongDate(new Date(reply.acceptedAt)) : null} commentsLeft={reply.commentsLeft} />
      )}
    </Shell>
  );
}

export default function ClientProposalPage(props: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<Shell><div className="skeleton h-96" aria-busy="true" aria-label="Loading proposal" /></Shell>}>
      <Proposal params={props.params} />
    </Suspense>
  );
}
