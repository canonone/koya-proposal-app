import { describe, expect, it, vi } from "vitest";
import { generatePassword, validateNewPassword } from "./password";
import {
  emailDomain, noticeFor, RATE_LIMIT_MESSAGE, requestPasswordReset, resolveConfirm, RESET_PATH, RESET_SENT_MESSAGE, type ResetDeps, type ResetError,
} from "./reset";

const params = (q: string) => new URL(`https://app.test/auth/confirm?${q}`).searchParams;

describe("forgot password", () => {
  const deps = (error: ResetError, sendReset = vi.fn(async () => ({ error }))) => {
    const log = vi.fn();
    return { d: { sendReset, log } as ResetDeps, sendReset, log };
  };

  it("gives the identical message for an existing account, an unknown address and an invalid address", async () => {
    const known = await requestPasswordReset(deps(null).d, "ada@example.test");
    const unknown = await requestPasswordReset(deps({ status: 400, code: "user_not_found", message: "User not found" }).d, "nobody@example.test");
    const invalid = await requestPasswordReset(deps(null).d, "not an email");
    expect(known).toEqual({ message: RESET_SENT_MESSAGE, rateLimited: false });
    expect(unknown).toEqual(known);
    expect(invalid).toEqual(known);
  });

  it("does not even call the provider for an invalid address", async () => {
    const { d, sendReset } = deps(null);
    await requestPasswordReset(d, "   ");
    expect(sendReset).not.toHaveBeenCalled();
  });

  it("maps a rate limit to its own message", async () => {
    for (const e of [{ status: 429 }, { code: "over_email_send_rate_limit" }, { message: "email rate limit exceeded" }]) {
      const r = await requestPasswordReset(deps(e).d, "ada@example.test");
      expect(r).toEqual({ message: RATE_LIMIT_MESSAGE, rateLimited: true });
    }
  });

  it("logs failures with the domain only, never the address", async () => {
    const { d, log } = deps({ status: 500, code: "unexpected_failure", message: "smtp down for ada@example.test" });
    const r = await requestPasswordReset(d, "Ada@Example.test");
    expect(r.message).toBe(RESET_SENT_MESSAGE);
    const line = JSON.stringify(log.mock.calls);
    expect(line).toContain("example.test");
    expect(line).not.toContain("ada@");
    expect(line).not.toContain("smtp down"); // the provider's message can echo the address
  });

  it("a provider exception still gives the same message and logs only the domain", async () => {
    const log = vi.fn();
    const r = await requestPasswordReset({ sendReset: async () => { throw new Error("boom ada@example.test"); }, log }, "ada@example.test");
    expect(r.message).toBe(RESET_SENT_MESSAGE);
    expect(JSON.stringify(log.mock.calls)).not.toContain("ada@");
  });

  it("extracts the domain", () => {
    expect(emailDomain("a@B.Test")).toBe("b.test");
    expect(emailDomain("nope")).toBe("(invalid)");
  });
});

describe("/auth/confirm", () => {
  it("accepts only type=recovery with a token", () => {
    expect(resolveConfirm(params("token_hash=abc&type=recovery")).ok).toBe(true);
    for (const q of ["token_hash=abc&type=signup", "token_hash=abc&type=magiclink", "token_hash=abc", "type=recovery", "token_hash=&type=recovery"]) {
      expect(resolveConfirm(params(q)).ok, q).toBe(false);
    }
    expect(resolveConfirm(params(`token_hash=${"a".repeat(501)}&type=recovery`)).ok).toBe(false);
  });

  it("next is an allow-list of one: anything else becomes /reset-password", () => {
    for (const next of ["/reset-password", "/admin/users", "https://evil.example", "//evil.example", "/reset-password/../x", ""]) {
      expect(resolveConfirm(params(`token_hash=abc&type=recovery&next=${encodeURIComponent(next)}`)).next, next).toBe(RESET_PATH);
    }
    expect(resolveConfirm(params("token_hash=abc&type=recovery")).next).toBe(RESET_PATH);
  });

  it("notices come from a fixed list, not from the URL", () => {
    expect(noticeFor("invalid_link")).toBe("That link is invalid or has expired. Request a new one.");
    expect(noticeFor("password_updated")).toBe("Password updated. Sign in with your new password.");
    expect(noticeFor("<script>alert(1)</script>")).toBeNull();
    expect(noticeFor(undefined)).toBeNull();
    expect(noticeFor("constructor")).toBeNull();
  });
});

describe("password rules (reset, account and admin forms)", () => {
  it("needs 12 characters and a matching confirmation", () => {
    expect(validateNewPassword("x".repeat(11), "x".repeat(11))).toMatch(/at least 12/);
    expect(validateNewPassword("x".repeat(12), "x".repeat(12))).toBeNull();
    expect(validateNewPassword("x".repeat(12), "y".repeat(12))).toMatch(/do not match/);
    expect(validateNewPassword("x".repeat(73))).toMatch(/at most/);
    expect(validateNewPassword("x".repeat(12))).toBeNull(); // no confirmation given
  });

  it("generated passwords are valid, varied and contain every kind of character", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const p = generatePassword();
      seen.add(p);
      expect(validateNewPassword(p)).toBeNull();
      expect(p).toMatch(/[a-z]/); expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[0-9]/); expect(p).toMatch(/[^A-Za-z0-9]/);
    }
    expect(seen.size).toBe(50);
    expect(generatePassword(4).length).toBe(12); // never shorter than the minimum
  });
});
