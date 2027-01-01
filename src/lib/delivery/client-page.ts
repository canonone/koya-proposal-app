// Data for the public client page /p/<token> (step 6). Pure logic over an injected store.
// It returns ONLY what the client may see: no gaps, warnings, dismissals, comments, materials or other intake fields.

import { SECTION_KEYS, SECTION_TITLES } from "../generation/types";
import { isClearedBy, type LastError } from "../last-error";
import type { EventInput, SectionRow } from "../sections/service";
import type { Versions } from "./service";

export const PUBLIC_STATUSES = ["approved", "sending", "sent", "send_failed"];

/** The few proposal fields the store may hand to this page (the database query selects exactly these). */
export type PublicProposal = {
  id: string; status: string; company_name: string; salesperson_name: string; approved_at: string | null;
  /** Used only to decide whether an earlier "document" error is now resolved. Never returned to the page. */
  last_error?: LastError;
};

export interface ClientPageStore {
  findByToken(token: string): Promise<PublicProposal | null>;
  getApprovedVersions(proposalId: string): Promise<Versions | null>;
  /** The section rows at exactly these versions (not the newest). */
  getSectionVersions(proposalId: string, versions: Versions): Promise<SectionRow[]>;
  updateProposal(id: string, patch: Record<string, unknown>): Promise<void>;
  logEvent(e: EventInput): Promise<string | null>;
}

export type ClientPage =
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "ok"; title: string; preparedBy: string; date: string; sections: { key: string; title: string; content: string }[] };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const formatDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

export async function loadClientPage(store: ClientPageStore, token: string, now: () => Date = () => new Date()): Promise<ClientPage> {
  // A token that cannot be one of ours is treated like an unknown token, without a database call.
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return { kind: "unavailable" };

  let proposal: PublicProposal | null;
  try {
    proposal = await store.findByToken(token);
  } catch (e) {
    // We do not know which proposal this is, so nothing can be logged against it.
    console.error(JSON.stringify({ level: "error", event: "client_page_lookup_failed", message: e instanceof Error ? e.message : String(e) }));
    return { kind: "error", message: "The proposal could not be loaded right now. Please try again later." };
  }
  if (!proposal || !PUBLIC_STATUSES.includes(proposal.status)) return { kind: "unavailable" };

  try {
    const approved = await store.getApprovedVersions(proposal.id);
    if (!approved) throw new Error("No approval record with section versions was found for this proposal.");
    const rows = await store.getSectionVersions(proposal.id, approved);
    const sections = SECTION_KEYS.map((k) => {
      const row = rows.find((r) => r.section_key === k && r.version === approved[k]);
      if (!row) throw new Error(`Approved version ${approved[k] ?? "(none)"} of the "${SECTION_TITLES[k]}" section is missing.`);
      return { key: k, title: row.title || SECTION_TITLES[k], content: row.content };
    });
    const date = proposal.approved_at ? new Date(proposal.approved_at) : now();
    // The page rendered: an earlier "document" failure is resolved.
    if (isClearedBy(proposal.last_error, "document")) {
      try {
        await store.updateProposal(proposal.id, { last_error: null });
        await store.logEvent({ proposalId: proposal.id, step: "document", outcome: "success", message: "Client page rendered again; the earlier document error is resolved", actorId: null });
      } catch (e) {
        console.error(JSON.stringify({ level: "error", event: "document_error_clear_failed", proposalId: proposal.id, message: e instanceof Error ? e.message : String(e) }));
      }
    }
    return {
      kind: "ok", title: `Proposal for ${proposal.company_name}`,
      preparedBy: `Prepared by ${proposal.salesperson_name}, Koya Talent`, date: formatDate(date), sections,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // The salesperson sees this on the proposal page; the client sees a plain error.
    try {
      await store.updateProposal(proposal.id, { last_error: { step: "document", message, at: now().toISOString() } });
    } catch { /* the event below still records it */ }
    await store.logEvent({ proposalId: proposal.id, step: "document", outcome: "failure", message, actorId: null });
    return { kind: "error", message: "This proposal could not be displayed because of a problem on our side. Please contact Koya Talent." };
  }
}
