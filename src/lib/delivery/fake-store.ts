// In-memory store for the delivery tests. It mimics the database rules that matter:
// the claim is ONE conditional update (serialised, like a row lock), and at most one 'success'
// attempt per idempotency key (the unique index from migration 0003).
import { FakeStore, OWNER } from "../sections/fake-store";
import type { EventInput, SectionRow } from "../sections/service";
import { SECTION_KEYS, type IntakeData } from "../generation/types";
import type { ClientPageStore, PublicProposal } from "./client-page";
import type { DeliveryStore, Versions } from "./service";

export type AttemptRow = {
  id: string; proposalId: string; provider: string; to: string; subject: string; idempotencyKey: string;
  outcome: "pending" | "success" | "failure"; providerMessageId: string | null; error: string | null;
};

export const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718";

export class FakeDeliveryStore extends FakeStore implements DeliveryStore, ClientPageStore {
  attempts: AttemptRow[] = [];
  /** When set, every logEvent fails with this message (and nothing is stored). */
  logFailure: string | null = null;
  failInsertAttempt: string | null = null;
  failStatusUpdateTo: string | null = null;
  claims = 0;
  /** The database clock (now()). Tests set it so the 5-minute rule is deterministic. */
  dbNow: () => Date = () => new Date();

  constructor(intake: IntakeData, status = "approved") {
    super(intake, status);
    Object.assign(this.proposal, { share_token: TOKEN, approval_round: 1, updated_at: "2027-01-02T09:00:00.000Z", approved_at: "2027-01-02T09:30:00.000Z" });
    if (["approved", "sending", "sent", "send_failed"].includes(status)) this.recordApproval();
  }

  /** Writes the 'approve' event with the current version of every section, as step 5 does. */
  recordApproval() {
    const versions = Object.fromEntries(SECTION_KEYS.map((k) => [k, this.current(k).version]));
    this.events.push({ proposalId: "p1", step: "approve", outcome: "success", message: "Approved", actorId: "user-manager", details: { versions } });
  }

  /** Adds a newer version of a section (as an edit would), making it current. */
  addVersion(key: string, content: string): SectionRow {
    const next = Math.max(...this.sections.filter((s) => s.section_key === key).map((s) => s.version)) + 1;
    for (const s of this.sections) if (s.section_key === key) s.is_current = false;
    const base = this.sections.find((s) => s.section_key === key)!;
    const row = { ...base, id: `s-${key}-${next}`, version: next, content, is_current: true };
    this.sections.push(row);
    return row;
  }

  successes() { return this.attempts.filter((a) => a.outcome === "success"); }

  override async logEvent(e: EventInput) {
    if (this.logFailure) return this.logFailure;
    this.events.push(e);
    return null;
  }
  override async updateProposal(id: string, patch: Record<string, unknown>) {
    if (this.failStatusUpdateTo && patch.status === this.failStatusUpdateTo) throw new Error("database is read-only");
    return super.updateProposal(id, patch);
  }

  async getApprovedVersions(): Promise<Versions | null> {
    const ev = [...this.events].reverse().find((e) => e.step === "approve" && e.outcome === "success");
    return (ev?.details as { versions?: Versions } | undefined)?.versions ?? null;
  }
  /** Mimics public.claim_proposal_send: one serialised statement, including the 5-minute stale rule. */
  claim(id?: string) {
    void id; // the fake holds a single proposal
    return this.serial(async () => {
      await Promise.resolve();
      const p = this.proposal;
      const now = this.dbNow();
      const staleBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
      const ok = ["approved", "send_failed"].includes(p.status) || (p.status === "sending" && (p.updated_at ?? "") < staleBefore);
      if (!ok) return null;
      this.claims++;
      Object.assign(p, { status: "sending", updated_at: now.toISOString() }); // the set_updated_at trigger
      return { ...p };
    });
  }
  /** The newest successful attempt: the fake keeps attempts in insertion order. */
  async getLatestSuccessAttemptId(): Promise<string | null> {
    const ok = this.attempts.filter((a) => a.outcome === "success");
    return ok.length > 0 ? ok[ok.length - 1].id : null;
  }
  async hasSuccessfulAttempt(key: string) { return this.attempts.some((a) => a.idempotencyKey === key && a.outcome === "success"); }
  async insertAttempt(a: { proposalId: string; provider: string; to: string; subject: string; idempotencyKey: string }) {
    if (this.failInsertAttempt) throw new Error(this.failInsertAttempt);
    const row: AttemptRow = { ...a, id: `a${this.attempts.length + 1}`, outcome: "pending", providerMessageId: null, error: null };
    this.attempts.push(row);
    return row.id;
  }
  async finishAttempt(id: string, r: { outcome: "success" | "failure"; providerMessageId?: string | null; error?: string | null }) {
    const row = this.attempts.find((a) => a.id === id)!;
    if (r.outcome === "success" && this.attempts.some((a) => a !== row && a.idempotencyKey === row.idempotencyKey && a.outcome === "success")) {
      throw new Error('duplicate key value violates unique constraint "send_attempts_one_success_per_key"');
    }
    Object.assign(row, { outcome: r.outcome, providerMessageId: r.providerMessageId ?? null, error: r.error ?? null });
  }

  // ---- public client page
  async findByToken(token: string): Promise<PublicProposal | null> {
    if (token !== this.proposal.share_token) return null;
    const p = this.proposal as unknown as Record<string, unknown>;
    return { id: p.id as string, status: p.status as string, company_name: p.company_name as string, salesperson_name: p.salesperson_name as string, approved_at: (p.approved_at as string) ?? null, last_error: (p.last_error as PublicProposal["last_error"]) ?? null };
  }
  async getSectionVersions(_id: string, versions: Versions) {
    return this.sections.filter((s) => versions[s.section_key] === s.version).map((s) => ({ ...s }));
  }
}
export { OWNER };
