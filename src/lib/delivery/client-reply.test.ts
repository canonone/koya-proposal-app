import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "../email/types";
import { buildClientReplyNotice } from "../email/template";
import type { EventInput } from "../sections/service";
import { makeUnlockCookie } from "./link-code";
import { ActivityPanel } from "../../app/(app)/proposals/[id]/activity-panel";
import {
  acceptProposal, ALREADY_ACCEPTED, CODE_NEEDED, cleanComment, commentOnProposal, loadReplyState, MAX_CLIENT_COMMENT, MAX_CLIENT_COMMENTS, NOT_OPEN,
  SAVE_FAILED, type ClientEventKind, type ClientReplyStore, type ReplyDeps, type ReplyTarget,
} from "./client-reply";

const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718";
const TARGET: ReplyTarget = { id: "p1", status: "sent", company_name: "Bright Logistics Ltd", client_name: "Amara Okoye", created_by: "u-owner", salesperson_name: "Sam Seller" };

type Row = { id: string; proposalId: string; kind: ClientEventKind; message: string; details: Record<string, unknown>; at: string };

class FakeReplyStore implements ClientReplyStore {
  target: ReplyTarget = { ...TARGET };
  rows: Row[] = [];
  logged: EventInput[] = [];
  ownerEmail: string | null = "sam@example.test";
  failInsert: string | null = null;
  private n = 0;
  async findReplyTarget(token: string) { return token === TOKEN ? { ...this.target } : null; }
  async insertClientEvent(e: { proposalId: string; kind: ClientEventKind; message: string; details: Record<string, unknown> }) {
    await Promise.resolve(); // lets two concurrent callers interleave, as two requests would
    if (this.failInsert) throw new Error(this.failInsert);
    const id = `e${++this.n}`;
    this.rows.push({ id, proposalId: e.proposalId, kind: e.kind, message: e.message, details: e.details, at: new Date(1_800_000_000_000 + this.n * 1000).toISOString() });
    return id;
  }
  async listClientEventIds(proposalId: string, kind: ClientEventKind) {
    await Promise.resolve();
    return this.rows.filter((r) => r.proposalId === proposalId && r.kind === kind).map((r) => r.id);
  }
  async deleteEvent(id: string) { this.rows = this.rows.filter((r) => r.id !== id); }
  async getClientState(proposalId: string) {
    const mine = this.rows.filter((r) => r.proposalId === proposalId);
    return { acceptedAt: mine.find((r) => r.kind === "client_accepted")?.at ?? null, commentCount: mine.filter((r) => r.kind === "client_comment").length };
  }
  attemptId: string | null = "att-1";
  async getLatestSuccessAttemptId() { return this.attemptId; }
  async getOwnerEmail() { return this.ownerEmail; }
  async logEvent(e: EventInput) { this.logged.push(e); return null; }
  count(kind: ClientEventKind) { return this.rows.filter((r) => r.kind === kind).length; }
}

function setup(opts: { sendFails?: boolean; baseUrl?: string } = {}) {
  const store = new FakeReplyStore();
  const sent: EmailMessage[] = [];
  const sendEmail = vi.fn(async (m: EmailMessage) => {
    if (opts.sendFails) throw new Error("SMTP send failed: connection refused");
    sent.push(m);
    return { provider: "mailtrap", messageId: "id" };
  });
  const deps: ReplyDeps = { store, sendEmail, baseUrl: opts.baseUrl ?? "https://app.example.test/" };
  return { store, sent, sendEmail, deps };
}

describe("client accepts", () => {
  it("records client_accepted once, as a document event with no actor", async () => {
    const { store, deps } = setup();
    const r = await acceptProposal(deps, TOKEN);
    expect(r).toMatchObject({ ok: true, accepted: true });
    expect(store.count("client_accepted")).toBe(1);
    expect(store.rows[0]).toMatchObject({ kind: "client_accepted", details: { event: "client_accepted" } });
  });

  it("a second click shows 'Already accepted' and adds nothing", async () => {
    const { store, sent, deps } = setup();
    await acceptProposal(deps, TOKEN);
    const again = await acceptProposal(deps, TOKEN);
    expect(again.message).toBe(ALREADY_ACCEPTED);
    expect(again.accepted).toBe(true);
    expect(store.count("client_accepted")).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("two clicks at the same moment still give exactly one acceptance and one email", async () => {
    const { store, sent, deps } = setup();
    const [a, b] = await Promise.all([acceptProposal(deps, TOKEN), acceptProposal(deps, TOKEN)]);
    expect(store.count("client_accepted")).toBe(1);
    expect([a.message, b.message].filter((m) => m === ALREADY_ACCEPTED)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });

  it("does not change the status", async () => {
    const { store, deps } = setup();
    await acceptProposal(deps, TOKEN);
    expect(store.target.status).toBe("sent");
  });

  it("keeps a note typed next to the button as a comment and puts it in the email", async () => {
    const { store, sent, deps } = setup();
    await acceptProposal(deps, TOKEN, "Looks good.\nPlease start on the 5th.");
    expect(store.count("client_accepted")).toBe(1);
    expect(store.count("client_comment")).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Please start on the 5th.");
  });
});

describe("client comments", () => {
  it("records client_comment with the text", async () => {
    const { store, deps } = setup();
    const r = await commentOnProposal(deps, TOKEN, "  Can we change the timeline?  ");
    expect(r.ok).toBe(true);
    expect(store.rows[0]).toMatchObject({ kind: "client_comment", details: { event: "client_comment", text: "Can we change the timeline?" } });
  });

  it("refuses an empty comment and a comment over 1000 characters", async () => {
    const { store, deps } = setup();
    expect((await commentOnProposal(deps, TOKEN, "   ")).ok).toBe(false);
    const big = await commentOnProposal(deps, TOKEN, "x".repeat(MAX_CLIENT_COMMENT + 1));
    expect(big.ok).toBe(false);
    expect(big.message).toMatch(/too long \(1001 characters\).*limit is 1000/);
    expect(store.rows).toHaveLength(0);
    expect((await commentOnProposal(deps, TOKEN, "x".repeat(MAX_CLIENT_COMMENT))).ok).toBe(true);
  });

  it("allows at most 5 comments per proposal", async () => {
    const { store, deps } = setup();
    for (let i = 1; i <= MAX_CLIENT_COMMENTS; i++) expect((await commentOnProposal(deps, TOKEN, `Comment ${i}`)).ok).toBe(true);
    const sixth = await commentOnProposal(deps, TOKEN, "Comment 6");
    expect(sixth.ok).toBe(false);
    expect(sixth.message).toMatch(/maximum of 5 comments/);
    expect(store.count("client_comment")).toBe(5);
  });

  it("keeps the limit when several comments arrive at the same moment", async () => {
    const { store, deps } = setup();
    for (let i = 0; i < 3; i++) await commentOnProposal(deps, TOKEN, `Early ${i}`);
    const results = await Promise.all([1, 2, 3, 4].map((i) => commentOnProposal(deps, TOKEN, `Race ${i}`)));
    expect(store.count("client_comment")).toBe(5);
    expect(results.filter((r) => r.ok)).toHaveLength(2);
  });

  it("stores HTML as plain text and every place that shows it escapes it", async () => {
    const { store, sent, deps } = setup();
    const evil = `<script>alert("x")</script> <img src=x onerror=alert(1)>`;
    await commentOnProposal(deps, TOKEN, evil);
    expect(store.rows[0].details.text).toBe(evil); // stored as typed, never interpreted
    expect(sent[0].html).not.toContain("<script>");
    expect(sent[0].html).toContain("&lt;script&gt;");
    expect(sent[0].html).not.toContain("<img");
    // The internal Activity panel renders through React, which escapes text.
    const html = renderToStaticMarkup(createElement(ActivityPanel, {
      proposalId: "p1", events: [], clientResponse: { acceptedAt: null, comments: [{ id: "c1", at: "2027-01-02T10:00:00Z", text: evil }] },
    }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("drops control characters and normalises line breaks", () => {
    expect(cleanComment("a\r\nb\u0000c\u0007\t d ")).toBe("a\nbc\t d");
  });
});

describe("who may reply", () => {
  it("refuses a bad token without touching the database", async () => {
    const { store, deps } = setup();
    const spy = vi.spyOn(store, "findReplyTarget");
    expect(await acceptProposal(deps, "short")).toMatchObject({ ok: false, message: NOT_OPEN });
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses an unknown token", async () => {
    const { deps } = setup();
    expect(await commentOnProposal(deps, "z".repeat(48), "Hello")).toMatchObject({ ok: false, message: NOT_OPEN });
    expect(await acceptProposal(deps, "z".repeat(48))).toMatchObject({ ok: false, message: NOT_OPEN });
  });

  it("refuses every status except sent", async () => {
    for (const status of ["draft", "pending_approval", "changes_requested", "approved", "sending", "send_failed"]) {
      const { store, deps } = setup();
      store.target.status = status;
      expect((await acceptProposal(deps, TOKEN)).message).toBe(NOT_OPEN);
      expect((await commentOnProposal(deps, TOKEN, "Hi")).message).toBe(NOT_OPEN);
      expect(store.rows).toHaveLength(0);
    }
  });

  it("the page state offers replies only while the status is sent", async () => {
    const { store } = setup();
    expect(await loadReplyState(store, TOKEN)).toMatchObject({ canReply: true, accepted: false, commentsLeft: 5 });
    await acceptProposal({ store, sendEmail: vi.fn(async () => ({ provider: "x", messageId: "1" })), baseUrl: "https://a.test" }, TOKEN);
    expect(await loadReplyState(store, TOKEN)).toMatchObject({ canReply: true, accepted: true });
    store.target.status = "approved";
    expect((await loadReplyState(store, TOKEN)).canReply).toBe(false);
    expect((await loadReplyState(store, "nope")).canReply).toBe(false);
  });
});

describe("email to the salesperson", () => {
  it("goes to the owner with the company and a link built from APP_BASE_URL", async () => {
    const { sent, deps } = setup();
    await acceptProposal(deps, TOKEN);
    await commentOnProposal(deps, TOKEN, "A question");
    expect(sent.map((m) => m.to)).toEqual(["sam@example.test", "sam@example.test"]);
    expect(sent[0].subject).toBe("Client accepted: Bright Logistics Ltd");
    expect(sent[1].subject).toBe("Client commented: Bright Logistics Ltd");
    expect(sent[1].text).toContain("https://app.example.test/proposals/p1");
    expect(sent[1].text).toContain("A question");
  });

  it("an email failure is recorded as an event and never fails the action", async () => {
    const { store, deps } = setup({ sendFails: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await acceptProposal(deps, TOKEN);
    const c = await commentOnProposal(deps, TOKEN, "Hello");
    expect(a.ok).toBe(true);
    expect(c.ok).toBe(true);
    expect(store.count("client_accepted")).toBe(1);
    const failures = store.logged.filter((e) => e.outcome === "failure" && e.details?.event === "notify_salesperson");
    expect(failures).toHaveLength(2);
    expect(failures[0].message).toContain("connection refused");
    expect(spy.mock.calls.some((c2) => String(c2[0]).includes("notify_salesperson_failed"))).toBe(true);
    spy.mockRestore();
  });

  it("records a failure (and still succeeds) when the owner has no email or APP_BASE_URL is missing", async () => {
    const one = setup();
    one.store.ownerEmail = null;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await acceptProposal(one.deps, TOKEN)).ok).toBe(true);
    expect(one.store.logged[0].message).toContain("no email address");
    const two = setup({ baseUrl: "" });
    expect((await commentOnProposal(two.deps, TOKEN, "Hi")).ok).toBe(true);
    expect(two.store.logged[0].message).toContain("APP_BASE_URL");
    expect(two.sendEmail).not.toHaveBeenCalled();
  });

  it("does not delay the action when a scheduler is given", async () => {
    const { sendEmail, deps } = setup();
    let later: (() => Promise<void>) | null = null;
    expect((await acceptProposal({ ...deps, schedule: (fn) => { later = fn; } }, TOKEN)).ok).toBe(true);
    expect(sendEmail).not.toHaveBeenCalled();
    await later!();
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("the email body is plain text in both forms", () => {
    const m = buildClientReplyNotice({ kind: "commented", companyName: "A & B <Co>", clientName: "Ann", comment: "<b>hi</b>", link: "https://a.test/proposals/1" });
    expect(m.html).toContain("A &amp; B &lt;Co&gt;");
    expect(m.html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(m.text).toContain("<b>hi</b>"); // plain text part is not HTML
  });
});

describe("failures are contained", () => {
  it("a database error gives a plain message to the client and a failure event", async () => {
    const { store, deps } = setup();
    store.failInsert = "connection to the database was lost";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await commentOnProposal(deps, TOKEN, "Hello");
    expect(r).toEqual({ ok: false, message: SAVE_FAILED });
    expect(r.message).not.toContain("database");
    expect(store.logged[0]).toMatchObject({ outcome: "failure", step: "document" });
    expect(store.logged[0].message).toContain("connection to the database was lost");
    spy.mockRestore();
  });
});

describe("access code on replies", () => {
  const SECRET = "test-secret-not-a-real-key";
  const withAccess = (cookie: string | undefined) => {
    const s = setup();
    s.deps.access = { secret: SECRET, cookie };
    return s;
  };

  it("accept and comment need the unlock cookie", async () => {
    const { store, deps } = withAccess(undefined);
    expect(await acceptProposal(deps, TOKEN)).toEqual({ ok: false, message: CODE_NEEDED });
    expect(await commentOnProposal(deps, TOKEN, "Hello")).toEqual({ ok: false, message: CODE_NEEDED });
    expect(store.rows).toHaveLength(0);
  });

  it("a garbage cookie, a cookie from another token and a cookie from an older attempt are refused", async () => {
    const otherToken = makeUnlockCookie(SECRET, "b".repeat(48), "att-1");
    const oldAttempt = makeUnlockCookie(SECRET, TOKEN, "att-0");
    for (const cookie of ["garbage", otherToken, oldAttempt]) {
      const { store, deps } = withAccess(cookie);
      expect((await acceptProposal(deps, TOKEN)).message).toBe(CODE_NEEDED);
      expect(store.rows).toHaveLength(0);
    }
  });

  it("the valid cookie for this token and the latest attempt lets both actions through", async () => {
    const { store, deps } = withAccess(makeUnlockCookie(SECRET, TOKEN, "att-1"));
    expect((await acceptProposal(deps, TOKEN)).ok).toBe(true);
    expect((await commentOnProposal(deps, TOKEN, "Hello")).ok).toBe(true);
    expect(store.rows).toHaveLength(2);
  });

  it("with the feature off (no access setting) replies work as before", async () => {
    const { deps } = setup();
    expect(deps.access).toBeUndefined();
    expect((await acceptProposal(deps, TOKEN)).ok).toBe(true);
  });
});
