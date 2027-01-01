import { Suspense } from "react";
import type { Metadata } from "next";
import ReactMarkdown from "react-markdown";
import { createDeliveryStore } from "@/lib/delivery/store";
import { loadClientPage, type ClientPage } from "@/lib/delivery/client-page";
import { PrintButton } from "./print-button";

// Public page, no sign-in. Never indexed.
export const metadata: Metadata = {
  title: "Proposal",
  robots: { index: false, follow: false, nocache: true },
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl bg-white p-8 text-gray-900 print:max-w-none print:p-0">
      {/* The internal navigation is for signed-in staff only: never part of the client page. */}
      <style>{`nav[aria-label="Main"] { display: none; }`}</style>
      {children}
    </main>
  );
}

async function Proposal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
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
        <h1 className="text-xl font-semibold">This proposal is not available</h1>
        <p className="mt-2 text-gray-700">The link may be wrong, or the proposal is not ready to be viewed.</p>
      </Shell>
    );
  }
  if (page.kind === "error") {
    return (
      <Shell>
        <h1 className="text-xl font-semibold">This proposal could not be displayed</h1>
        <p role="alert" className="mt-2 text-gray-700">{page.message}</p>
      </Shell>
    );
  }
  return (
    <Shell>
      <header className="mb-6 space-y-1 border-b border-gray-300 pb-4">
        <h1 className="text-3xl font-semibold">{page.title}</h1>
        <p className="text-gray-700">{page.preparedBy}</p>
        <p className="text-gray-700">{page.date}</p>
        <div className="pt-3 print:hidden"><PrintButton /></div>
      </header>
      {page.sections.map((s) => (
        <section key={s.key} className="mb-6 break-inside-avoid-page">
          <h2 className="mb-2 text-xl font-semibold">{s.title}</h2>
          <div className="space-y-3 [&_h3]:mt-3 [&_h3]:font-semibold [&_ol]:ml-5 [&_ol]:list-decimal [&_ul]:ml-5 [&_ul]:list-disc">
            <ReactMarkdown>{s.content}</ReactMarkdown>
          </div>
        </section>
      ))}
    </Shell>
  );
}

export default function ClientProposalPage(props: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<Shell><p className="text-gray-500">Loading...</p></Shell>}>
      <Proposal params={props.params} />
    </Suspense>
  );
}
