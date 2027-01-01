import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { intake } from "../generation/fixtures";
import type { SendEmail } from "../email/types";
import { OWNER } from "../sections/fake-store";
import nextConfig from "../../../next.config";
import { FakeDeliveryStore, TOKEN } from "./fake-store";
import {
  CODE_ALPHABET, CODE_LENGTH, canSeeLinkCode, linkCode, makeUnlockCookie, normalizeCode, resolveGate, unlockWithCode, verifyCode,
  verifyUnlockCookie, UNLOCK_SECONDS,
} from "./link-code";
import { sendToClient, type DeliveryDeps } from "./service";

const SECRET = "test-secret-not-a-real-key";
const NOW = new Date("2027-01-02T10:00:00.000Z");

describe("the code", () => {
  it("is 10 characters from the safe alphabet", () => {
    const c = linkCode(SECRET, "attempt-1");
    expect(c).toHaveLength(CODE_LENGTH);
    expect([...c].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    expect(CODE_ALPHABET).not.toMatch(/[IO01]/);
  });
  it("is the same for the same attempt id and different for different ids or secrets", () => {
    expect(linkCode(SECRET, "attempt-1")).toBe(linkCode(SECRET, "attempt-1"));
    expect(linkCode(SECRET, "attempt-1")).not.toBe(linkCode(SECRET, "attempt-2"));
    expect(linkCode(SECRET, "attempt-1")).not.toBe(linkCode("another-secret", "attempt-1"));
  });
  it("accepts any case, spaces and dashes, and refuses a wrong code", () => {
    const c = linkCode(SECRET, "attempt-1");
    expect(verifyCode(SECRET, "attempt-1", c.toLowerCase())).toBe(true);
    expect(verifyCode(SECRET, "attempt-1", `${c.slice(0, 5)}-${c.slice(5)}`)).toBe(true);
    expect(verifyCode(SECRET, "attempt-1", ` ${c.slice(0, 3)} ${c.slice(3, 7)}  ${c.slice(7)} `)).toBe(true);
    expect(normalizeCode(" ab-cd ")).toBe("ABCD");
    expect(verifyCode(SECRET, "attempt-1", "AAAAAAAAAA")).toBe(false);
    expect(verifyCode(SECRET, "attempt-1", "")).toBe(false);
    expect(verifyCode(SECRET, "attempt-1", c + "X")).toBe(false);
    expect(verifyCode(SECRET, "attempt-1", c.slice(0, 9))).toBe(false);
    expect(verifyCode(SECRET, "attempt-2", c)).toBe(false); // the code of another attempt
  });
});

describe("the unlock cookie", () => {
  const A = "b".repeat(48);
  it("works for its own token and attempt for 24 hours, then expires", () => {
    const c = makeUnlockCookie(SECRET, TOKEN, "att-1", NOW);
    expect(verifyUnlockCookie(SECRET, TOKEN, "att-1", c, NOW)).toBe(true);
    expect(verifyUnlockCookie(SECRET, TOKEN, "att-1", c, new Date(NOW.getTime() + (UNLOCK_SECONDS - 5) * 1000))).toBe(true);
    expect(verifyUnlockCookie(SECRET, TOKEN, "att-1", c, new Date(NOW.getTime() + (UNLOCK_SECONDS + 5) * 1000))).toBe(false);
  });
  it("is refused for another token, another attempt (after a re-send), another secret, or when changed", () => {
    const c = makeUnlockCookie(SECRET, TOKEN, "att-1", NOW);
    expect(verifyUnlockCookie(SECRET, A, "att-1", c, NOW)).toBe(false);
    expect(verifyUnlockCookie(SECRET, TOKEN, "att-2", c, NOW)).toBe(false);
    expect(verifyUnlockCookie("other-secret", TOKEN, "att-1", c, NOW)).toBe(false);
    const [exp, mac] = c.split(".");
    expect(verifyUnlockCookie(SECRET, TOKEN, "att-1", `${Number(exp) + 999999}.${mac}`, NOW)).toBe(false); // longer expiry
    for (const bad of [undefined, "", "x", "1.2.3", `${exp}.`, `abc.${mac}`]) expect(verifyUnlockCookie(SECRET, TOKEN, "att-1", bad, NOW)).toBe(false);
  });
});

describe("the page gate", () => {
  async function sentStore(status = "approved") {
    const store = new FakeDeliveryStore(intake, status);
    if (status === "approved") {
      const id = await store.insertAttempt({ proposalId: "p1", provider: "mailtrap", to: "x@example.test", subject: "s", idempotencyKey: "p1-1" });
      await store.finishAttempt(id, { outcome: "success", providerMessageId: "m" });
      store.proposal.status = "sent";
    }
    return store;
  }

  it("is locked with no cookie, and opens with the cookie from a correct code", async () => {
    const store = await sentStore();
    expect(await resolveGate(store, SECRET, TOKEN, undefined, NOW)).toBe("locked");
    const attemptId = (await store.getLatestSuccessAttemptId())!;
    const r = await unlockWithCode(store, SECRET, TOKEN, linkCode(SECRET, attemptId).toLowerCase(), NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect(await resolveGate(store, SECRET, TOKEN, r.cookie, NOW)).toBe("open");
  });

  it("refuses a wrong code and issues no cookie", async () => {
    const store = await sentStore();
    expect(await unlockWithCode(store, SECRET, TOKEN, "AAAAAAAAAA", NOW)).toEqual({ ok: false });
    expect(await unlockWithCode(store, SECRET, TOKEN, "", NOW)).toEqual({ ok: false });
  });

  it("refuses a cookie made for another token", async () => {
    const store = await sentStore();
    const attemptId = (await store.getLatestSuccessAttemptId())!;
    const foreign = makeUnlockCookie(SECRET, "c".repeat(48), attemptId, NOW);
    expect(await resolveGate(store, SECRET, TOKEN, foreign, NOW)).toBe("locked");
  });

  it("is OFF without a secret: the page stays open and the database is not even asked", async () => {
    const store = await sentStore();
    const spy = vi.spyOn(store, "findByToken");
    expect(await resolveGate(store, undefined, TOKEN, undefined, NOW)).toBe("open");
    expect(spy).not.toHaveBeenCalled();
  });

  it("never shows the form for an unknown, malformed or unavailable proposal, or one that was never sent", async () => {
    const store = await sentStore();
    expect(await resolveGate(store, SECRET, "z".repeat(48), undefined, NOW)).toBe("open"); // unknown token
    expect(await resolveGate(store, SECRET, "short", undefined, NOW)).toBe("open");
    store.proposal.status = "draft";
    expect(await resolveGate(store, SECRET, TOKEN, undefined, NOW)).toBe("open"); // the page then says "not available"
    const fresh = new FakeDeliveryStore(intake, "approved"); // approved, no email sent yet: no code exists
    expect(await resolveGate(fresh, SECRET, TOKEN, undefined, NOW)).toBe("open");
    expect(await unlockWithCode(store, SECRET, TOKEN, "AAAAAAAAAA", NOW)).toEqual({ ok: false });
  });
});

describe("the email", () => {
  function setup(linkSecret?: string, failFirst = false) {
    const store = new FakeDeliveryStore(intake, "approved");
    store.dbNow = () => NOW;
    let calls = 0;
    const sendEmail = vi.fn<SendEmail>(async () => {
      if (failFirst && ++calls === 1) throw new Error("SMTP send failed: timeout");
      return { provider: "mailtrap", messageId: "m" };
    });
    const deps: DeliveryDeps = { store, sendEmail, provider: "mailtrap", baseUrl: "https://app.example.test", linkSecret, now: () => NOW };
    return { store, sendEmail, deps };
  }

  it("has the code next to the link and the sentence, in text and HTML", async () => {
    const { store, sendEmail, deps } = setup(SECRET);
    await sendToClient(deps, OWNER, "p1");
    const code = linkCode(SECRET, (await store.getLatestSuccessAttemptId())!);
    const m = sendEmail.mock.calls[0][0];
    expect(m.text).toContain(`Access code: ${code}`);
    expect(m.text).toContain("You will be asked for this code when you open the link.");
    expect(m.text.indexOf(`/p/${TOKEN}`)).toBeLessThan(m.text.indexOf(code));
    expect(m.html).toContain(code);
    expect(m.html).toContain("You will be asked for this code when you open the link.");
  });

  it("after a failed send and a retry, the code is the one of the attempt that became the latest success", async () => {
    const { store, sendEmail, deps } = setup(SECRET, true);
    await expect(sendToClient(deps, OWNER, "p1")).rejects.toThrow();
    await sendToClient(deps, OWNER, "p1");
    const sentCode = /Access code: (\w+)/.exec(sendEmail.mock.calls[1][0].text)![1];
    expect(sentCode).toBe(linkCode(SECRET, (await store.getLatestSuccessAttemptId())!));
    const failedCode = /Access code: (\w+)/.exec(sendEmail.mock.calls[0][0].text)![1];
    expect(sentCode).not.toBe(failedCode); // the failed attempt's code no longer opens the page
  });

  it("has no code and no sentence when the feature is off, and sending still works", async () => {
    const { store, sendEmail, deps } = setup(undefined);
    await sendToClient(deps, OWNER, "p1");
    expect(store.proposal.status).toBe("sent");
    const m = sendEmail.mock.calls[0][0];
    expect(m.text).not.toMatch(/access code|asked for this code/i);
    expect(m.html).not.toMatch(/access code|asked for this code/i);
  });
});

describe("the internal code row", () => {
  it("is shown to the owner, managers and admins of a sent proposal, and to nobody else", () => {
    const base = { userId: "u1", ownerId: "owner", status: "sent" };
    expect(canSeeLinkCode({ ...base, role: "salesperson", userId: "owner" })).toBe(true);
    expect(canSeeLinkCode({ ...base, role: "manager" })).toBe(true);
    expect(canSeeLinkCode({ ...base, role: "admin" })).toBe(true);
    expect(canSeeLinkCode({ ...base, role: "salesperson" })).toBe(false); // a salesperson who does not own it
    expect(canSeeLinkCode({ ...base, role: "salesperson", userId: "owner", status: "approved" })).toBe(false);
    expect(canSeeLinkCode({ ...base, role: "manager", status: "pending_approval" })).toBe(false);
  });
});

describe("the public route", () => {
  it("sends Referrer-Policy: no-referrer for /p/*", async () => {
    const rules = await nextConfig.headers!();
    const rule = rules.find((r) => r.source === "/p/:path*");
    expect(rule?.headers).toContainEqual({ key: "Referrer-Policy", value: "no-referrer" });
  });
  it("keeps the noindex robots tag on the client page", () => {
    const src = readFileSync("src/app/(bare)/p/[token]/page.tsx", "utf8");
    expect(src).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false/);
  });
});
