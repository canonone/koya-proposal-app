import { describe, expect, it, vi } from "vitest";
import { intake } from "../generation/fixtures";
import type { SendEmail } from "../email/types";
import { APPROVER, OTHER_SALESPERSON, OWNER } from "../sections/fake-store";
import { FakeDeliveryStore, TOKEN } from "./fake-store";
import { DeliveryError, IN_PROGRESS, sendToClient, type DeliveryDeps } from "./service";

const NOW = new Date("2027-01-02T10:00:00.000Z");
const KEY = "p1-1";

function setup(status = "approved", email?: SendEmail) {
  const store = new FakeDeliveryStore(intake, status);
  store.dbNow = () => NOW;
  const sendEmail = vi.fn<SendEmail>(email ?? (async () => ({ provider: "mailtrap", messageId: "<msg-1@mailtrap>" })));
  const deps: DeliveryDeps = { store, sendEmail, provider: "mailtrap", baseUrl: "https://app.example.test", now: () => NOW };
  return { store, sendEmail, deps };
}
const refusal = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e as DeliveryError; }
  throw new Error("expected a refusal");
};
const events = (s: FakeDeliveryStore, step: string, outcome?: string) => s.events.filter((e) => e.step === step && (!outcome || e.outcome === outcome));

describe("send to client", () => {
  it("sends once, records the attempt with the provider message id, and marks the proposal sent", async () => {
    const { store, sendEmail, deps } = setup();
    const r = await sendToClient(deps, { ...OWNER }, "p1");

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: intake.client_email, subject: `Proposal for ${intake.company_name}`, idempotencyKey: KEY });
    expect(r).toMatchObject({ to: intake.client_email, provider: "mailtrap", messageId: "<msg-1@mailtrap>", link: `https://app.example.test/p/${TOKEN}` });
    expect(store.proposal).toMatchObject({ status: "sent", sent_at: NOW.toISOString() });
    expect(store.attempts).toEqual([expect.objectContaining({ outcome: "success", providerMessageId: "<msg-1@mailtrap>", idempotencyKey: KEY, provider: "mailtrap" })]);
    expect(events(store, "document", "success")[0].message).toMatch(/Client page ready: https:\/\/app\.example\.test\/p\//);
    expect(events(store, "send", "success")[0].details).toMatchObject({ to: intake.client_email, provider: "mailtrap", message_id: "<msg-1@mailtrap>", idempotency_key: KEY });
  });

  it("the email has the proposal link and the salesperson name", async () => {
    const { sendEmail, deps } = setup();
    await sendToClient(deps, OWNER, "p1");
    const msg = sendEmail.mock.calls[0][0];
    for (const body of [msg.text, msg.html]) {
      expect(body).toContain(`https://app.example.test/p/${TOKEN}`);
      expect(body).toContain(intake.salesperson_name);
    }
  });

  it("two concurrent sends give exactly one sendEmail call", async () => {
    const { store, sendEmail, deps } = setup("approved", async () => {
      await new Promise((r) => setTimeout(r, 15));
      return { provider: "mailtrap", messageId: "m1" };
    });
    const results = await Promise.allSettled([sendToClient(deps, OWNER, "p1"), sendToClient(deps, OWNER, "p1")]);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
    expect((lost.reason as DeliveryError).message).toBe(IN_PROGRESS);
    expect(store.successes()).toHaveLength(1);
    expect(store.proposal.status).toBe("sent");
  });

  it("is refused for an approver, a non-owner salesperson and every wrong status, and sends nothing", async () => {
    for (const actor of [APPROVER, OTHER_SALESPERSON]) {
      const { store, sendEmail, deps } = setup();
      expect((await refusal(sendToClient(deps, actor, "p1"))).code).toBe("forbidden");
      expect(sendEmail).not.toHaveBeenCalled();
      expect(store.proposal.status).toBe("approved");
      expect(events(store, "send", "failure")).toHaveLength(1);
    }
    for (const status of ["draft", "pending_approval", "changes_requested"]) {
      const { sendEmail, deps } = setup(status);
      const e = await refusal(sendToClient(deps, OWNER, "p1"));
      expect(e.code).toBe("status");
      expect(e.message).toMatch(/only after it has been approved/);
      expect(sendEmail).not.toHaveBeenCalled();
    }
    const sent = setup("sent");
    expect((await refusal(sendToClient(sent.deps, OWNER, "p1"))).message).toBe(IN_PROGRESS);
    expect(sent.sendEmail).not.toHaveBeenCalled();
  });

  it("refuses when a section changed after approval (version mismatch), before claiming anything", async () => {
    const { store, sendEmail, deps } = setup();
    store.addVersion("pricing", "Changed after approval.");

    const e = await refusal(sendToClient(deps, OWNER, "p1"));

    expect(e.code).toBe("blocked");
    expect(e.message).toMatch(/changed after it was approved/);
    expect(e.message).toMatch(/Pricing \(approved version 1, current 2\)/);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.claims).toBe(0);
    expect(store.proposal.status).toBe("approved");
    expect(events(store, "send", "failure")).toHaveLength(1);
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "send" });
  });

  it("refuses when there is no approval record", async () => {
    const { store, sendEmail, deps } = setup();
    store.events = store.events.filter((e) => e.step !== "approve");
    expect((await refusal(sendToClient(deps, OWNER, "p1"))).message).toMatch(/no approval record/);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("refuses with a clear message when APP_BASE_URL is missing, and sends nothing", async () => {
    const { store, sendEmail, deps } = setup();
    const e = await refusal(sendToClient({ ...deps, baseUrl: "" }, OWNER, "p1"));
    expect(e.code).toBe("config");
    expect(e.message).toMatch(/APP_BASE_URL/);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.proposal.status).toBe("approved");
  });
});

describe("failure and retry", () => {
  it("an email failure gives send_failed with the real error; Retry reuses the same key and exactly one success row exists", async () => {
    let calls = 0;
    const { store, sendEmail, deps } = setup("approved", async () => {
      if (++calls === 1) throw new Error("SMTP send failed: 535 Authentication failed");
      return { provider: "mailtrap", messageId: "m-2" };
    });

    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e).toMatchObject({ code: "failed", step: "send", message: "SMTP send failed: 535 Authentication failed" });
    expect(store.proposal.status).toBe("send_failed");
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "send", message: "SMTP send failed: 535 Authentication failed" });
    expect(store.attempts).toEqual([expect.objectContaining({ outcome: "failure", error: "SMTP send failed: 535 Authentication failed" })]);
    expect(events(store, "send", "failure")[0].message).toContain("535 Authentication failed");

    await sendToClient(deps, OWNER, "p1"); // Retry

    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls[0][0].idempotencyKey).toBe(KEY);
    expect(sendEmail.mock.calls[1][0].idempotencyKey).toBe(KEY); // the same key
    expect(store.proposal).toMatchObject({ status: "sent", last_error: null });
    expect(store.successes()).toHaveLength(1);
    expect(store.attempts.map((a) => a.outcome)).toEqual(["failure", "success"]);
  });

  it("does not send again when an earlier attempt for the key already succeeded (for example a lost status update)", async () => {
    const { store, sendEmail, deps } = setup();
    store.attempts.push({ id: "a0", proposalId: "p1", provider: "mailtrap", to: "x", subject: "s", idempotencyKey: KEY, outcome: "success", providerMessageId: "old", error: null });

    await sendToClient(deps, OWNER, "p1");

    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.proposal.status).toBe("sent");
    expect(store.successes()).toHaveLength(1);
  });

  it("if the attempt cannot be recorded (migration 0003 not run), nothing is sent and the send is marked failed", async () => {
    const { store, sendEmail, deps } = setup();
    store.failInsertAttempt = 'new row violates check constraint "send_attempts_outcome_check"';
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toMatch(/nothing was sent/);
    expect(e.message).toMatch(/send_attempts_outcome_check/);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.proposal.status).toBe("send_failed");
  });

  it("if the email went out but the status cannot be saved, it is NOT marked failed and the message id is shown", async () => {
    const { store, sendEmail, deps } = setup();
    store.failStatusUpdateTo = "sent";
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toMatch(/The email was sent \(message id <msg-1@mailtrap>\)/);
    expect(e.message).toMatch(/Do not send it again/);
    expect(store.proposal.status).toBe("sending"); // not send_failed: a retry must not resend
    expect(store.successes()).toHaveLength(1);
    // after 5 minutes it is reclaimed, and the guard finishes the job without a second email
    store.failStatusUpdateTo = null;
    store.proposal.updated_at = "2027-01-02T09:50:00.000Z";
    await sendToClient(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(store.proposal.status).toBe("sent");
  });
});

describe("an unexpected error never leaves a proposal stuck in 'sending' without an explanation", () => {
  it("before the email was started: the claim is released as send_failed, with last_error", async () => {
    const { store, sendEmail, deps } = setup();
    store.hasSuccessfulAttempt = async () => { throw new TypeError("kaboom"); };
    // this error is caught and reported by the service itself (failSend), so force a truly unexpected one instead:
    store.insertAttempt = async () => { throw new TypeError("kaboom"); };
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toMatch(/kaboom/);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.proposal.status).toBe("send_failed");
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "send" });
  });

  it("an error thrown by the claim itself (nothing was claimed) sets last_error and leaves the status alone", async () => {
    const { store, deps } = setup();
    store.claim = async () => { throw new Error("rpc failed"); };
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toBe("rpc failed");
    expect(store.proposal.status).toBe("approved");
    expect((store.proposal as Record<string, unknown>).last_error).toMatchObject({ step: "send", message: "rpc failed" });
    expect(events(store, "send", "failure")).toHaveLength(1);
  });
});

describe("stale 'sending' recovery", () => {
  it("a claim older than 5 minutes can be reclaimed", async () => {
    const { store, sendEmail, deps } = setup("sending");
    store.proposal.updated_at = "2027-01-02T09:54:00.000Z"; // 6 minutes before NOW
    await sendToClient(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(store.proposal.status).toBe("sent");
  });

  it("a fresh 'sending' cannot be reclaimed, and nothing is sent", async () => {
    const { store, sendEmail, deps } = setup("sending");
    store.proposal.updated_at = "2027-01-02T09:58:00.000Z"; // 2 minutes before NOW
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toBe(IN_PROGRESS);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(store.proposal.status).toBe("sending");
  });
});

describe("claim (mimics the SQL function claim_proposal_send)", () => {
  it("refuses a fresh 'sending' claim and reclaims a 6-minute-old one, moving updated_at forward", async () => {
    const fresh = setup("sending");
    fresh.store.proposal.updated_at = new Date(NOW.getTime() - 2 * 60_000).toISOString();
    expect(await fresh.store.claim("p1")).toBeNull();
    expect(fresh.store.claims).toBe(0);

    const edge = setup("sending");
    edge.store.proposal.updated_at = new Date(NOW.getTime() - 5 * 60_000).toISOString(); // exactly 5 minutes: not older
    expect(await edge.store.claim("p1")).toBeNull();

    const stale = setup("sending");
    stale.store.proposal.updated_at = new Date(NOW.getTime() - 6 * 60_000).toISOString();
    const row = await stale.store.claim("p1");
    expect(row).toMatchObject({ status: "sending", updated_at: NOW.toISOString() });
    expect(await stale.store.claim("p1")).toBeNull(); // now fresh again, so a second caller cannot take it
  });

  it("claims approved and send_failed, and nothing else", async () => {
    for (const [status, claimed] of [["approved", true], ["send_failed", true], ["draft", false], ["pending_approval", false], ["changes_requested", false], ["sent", false]] as const) {
      expect(!!(await setup(status).store.claim("p1"))).toBe(claimed);
    }
  });
});

describe("logging failures are surfaced", () => {
  it("a successful send whose events cannot be logged still succeeds and returns the logging errors", async () => {
    const { store, sendEmail, deps } = setup();
    store.logFailure = "Logging failed: connection to the database was lost";
    const r = await sendToClient(deps, OWNER, "p1");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(store.proposal.status).toBe("sent");
    expect(r.warnings).toContain("Logging failed: connection to the database was lost");
    expect(r.warnings.length).toBeGreaterThanOrEqual(2); // the 'document' and the 'send' event
  });

  it("a failed send whose failure event cannot be logged carries the logging error on the thrown error", async () => {
    const { store, deps } = setup("approved", async () => { throw new Error("boom"); });
    store.logFailure = "Logging failed: disk full";
    const e = await refusal(sendToClient(deps, OWNER, "p1"));
    expect(e.message).toBe("boom");
    expect(e.warnings).toContain("Logging failed: disk full");
    expect(store.proposal.status).toBe("send_failed");
  });
});
