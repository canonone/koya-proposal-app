import { describe, expect, it, vi } from "vitest";
import { intake } from "../generation/fixtures";
import type { EmailMessage } from "../email/types";
import { FakeStore, OWNER } from "../sections/fake-store";
import { submitForApproval, type ApprovalDeps } from "./service";
import { NOTIFY_EVENT, type Manager, type NotifyDeps } from "./notify";

const PEOPLE: (Manager & { role: string })[] = [
  { id: "m1", role: "manager", email: "manager1@example.test", full_name: "Mia Manager" },
  { id: "m2", role: "manager", email: "manager2@example.test", full_name: "Max Manager" },
  { id: "m3", role: "manager", email: "  ", full_name: "No Email" },
  { id: "s1", role: "salesperson", email: "sales@example.test" },
  { id: "a1", role: "admin", email: "admin@example.test" },
];

function setup(opts: { sendFails?: (to: string) => boolean; baseUrl?: string; listFails?: boolean } = {}) {
  const store = new FakeStore(intake, "draft");
  const sent: EmailMessage[] = [];
  const sendEmail = vi.fn(async (m: EmailMessage) => {
    if (opts.sendFails?.(m.to)) throw new Error("SMTP send failed: connection refused");
    sent.push(m);
    return { provider: "mailtrap", messageId: `id-${sent.length}` };
  });
  const notify: NotifyDeps = {
    sendEmail,
    baseUrl: opts.baseUrl ?? "https://app.example.test/",
    // Only role "manager" is returned, as the database query does.
    listManagers: async () => {
      if (opts.listFails) throw new Error("Could not list managers: db down");
      return PEOPLE.filter((p) => p.role === "manager");
    },
    alreadyNotified: async (id, round) =>
      store.events.some((e) => e.proposalId === id && e.step === "submit" && e.details?.event === NOTIFY_EVENT && e.details?.round === round),
  };
  const deps: ApprovalDeps = { store, notify, now: () => new Date("2027-01-02T10:00:00Z") };
  return { store, deps, sent, sendEmail };
}
const notifyEvents = (s: FakeStore) => s.events.filter((e) => e.details?.event === NOTIFY_EVENT);

describe("notify managers on submit", () => {
  it("sends one email per manager with an address, and none to salespeople or admins", async () => {
    const { deps, sent } = setup();
    await submitForApproval(deps, OWNER, "p1");
    expect(sent.map((m) => m.to).sort()).toEqual(["manager1@example.test", "manager2@example.test"]);
    expect(sent.some((m) => m.to.includes("sales@") || m.to.includes("admin@"))).toBe(false);
  });

  it("has the right subject, salesperson, company and a link built from APP_BASE_URL", async () => {
    const { deps, sent } = setup({ baseUrl: "https://app.example.test/" });
    await submitForApproval(deps, OWNER, "p1");
    const m = sent[0];
    expect(m.subject).toBe(`Proposal awaiting approval: ${intake.company_name}`);
    expect(m.text).toContain(intake.salesperson_name as string);
    expect(m.text).toContain(intake.company_name as string);
    expect(m.text).toContain("https://app.example.test/proposals/p1");
    expect(m.html).toContain('href="https://app.example.test/proposals/p1"');
  });

  it("records a success event with the round", async () => {
    const { store, deps } = setup();
    await submitForApproval(deps, OWNER, "p1");
    const ev = notifyEvents(store);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ outcome: "success", step: "submit", details: { event: NOTIFY_EVENT, round: 1, sent: 2 } });
  });

  it("still succeeds when sending throws, and records a failure event with the real error", async () => {
    const { store, deps } = setup({ sendFails: () => true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await submitForApproval(deps, OWNER, "p1");
    expect(r.round).toBe(1);
    expect(store.proposal.status).toBe("pending_approval");
    const ev = notifyEvents(store);
    expect(ev).toHaveLength(1);
    expect(ev[0].outcome).toBe("failure");
    expect(ev[0].message).toContain("connection refused");
    expect(spy.mock.calls.some((c) => String(c[0]).includes("notify_managers_failed"))).toBe(true);
    spy.mockRestore();
  });

  it("reports a partial failure but still notifies the other manager", async () => {
    const { store, deps, sent } = setup({ sendFails: (to) => to.startsWith("manager2") });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await submitForApproval(deps, OWNER, "p1");
    expect(sent.map((m) => m.to)).toEqual(["manager1@example.test"]);
    expect(notifyEvents(store)[0]).toMatchObject({ outcome: "failure", details: { sent: 1, failed: 1 } });
  });

  it("still succeeds when the manager list cannot be read, and records why", async () => {
    const { store, deps } = setup({ listFails: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await submitForApproval(deps, OWNER, "p1");
    expect(store.proposal.status).toBe("pending_approval");
    expect(notifyEvents(store)[0].message).toContain("db down");
  });

  it("records a clear failure when APP_BASE_URL is not set and sends nothing", async () => {
    const { store, deps, sendEmail } = setup({ baseUrl: "" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await submitForApproval(deps, OWNER, "p1");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(notifyEvents(store)[0].message).toContain("APP_BASE_URL");
  });

  it("does not notify when the submit is refused", async () => {
    const { store, deps, sendEmail } = setup();
    store.proposal.status = "approved";
    await expect(submitForApproval(deps, OWNER, "p1")).rejects.toThrow();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(notifyEvents(store)).toHaveLength(0);
  });

  it("sends at most once per approval round, and again in the next round", async () => {
    const { store, deps, sendEmail } = setup();
    await submitForApproval(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(2);
    // Same round again (simulated): nothing is sent.
    store.proposal.status = "draft"; store.proposal.approval_round = 0;
    await submitForApproval(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(2);
    // A new round notifies again.
    store.proposal.status = "changes_requested"; store.proposal.approval_round = 1;
    await submitForApproval(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(4);
  });

  it("does not delay the submit when a scheduler is given: the result comes back before the email is sent", async () => {
    const { deps, sendEmail } = setup();
    let later: (() => Promise<void>) | null = null;
    const r = await submitForApproval({ ...deps, schedule: (fn) => { later = fn; } }, OWNER, "p1");
    expect(r.round).toBe(1);
    expect(sendEmail).not.toHaveBeenCalled();
    await later!();
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it("survives a scheduler that throws", async () => {
    const { store, deps } = setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await submitForApproval({ ...deps, schedule: () => { throw new Error("no request scope"); } }, OWNER, "p1");
    expect(r.round).toBe(1);
    expect(store.proposal.status).toBe("pending_approval");
  });
});
