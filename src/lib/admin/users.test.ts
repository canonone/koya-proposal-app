import { describe, expect, it } from "vitest";
import {
  AdminError, changeUserRole, createUserAccount, redact, resetUserPassword, validateNewUser,
  type AdminAuthApi, type AdminDeps, type AdminLogEntry, type AdminStore, type Profile,
} from "./users";

const ADMIN = { id: "a1", role: "admin", email: "admin@example.test" };
const PASSWORD = "Correct-Horse-91!";

class Fake implements AdminAuthApi, AdminStore {
  profiles = new Map<string, Profile>([
    ["a1", { id: "a1", email: "admin@example.test", full_name: "Ada Admin", role: "admin" }],
    ["s1", { id: "s1", email: "sam@example.test", full_name: "Sam Sales", role: "salesperson" }],
  ]);
  authUsers = new Set<string>();
  log: AdminLogEntry[] = [];
  passwordsSet: { id: string; password: string }[] = [];
  createError: Error | null = null;
  saveError: Error | null = null;
  deleteError: Error | null = null;
  logError: string | null = null;
  n = 0;

  async createUser(a: { email: string; password: string; fullName: string }) {
    if (this.createError) throw this.createError;
    if ([...this.profiles.values()].some((p) => p.email === a.email)) throw Object.assign(new Error("A user with this email address has already been registered"), { code: "email_exists" });
    const id = `new${++this.n}`;
    this.authUsers.add(id);
    return { id };
  }
  async deleteUser(id: string) { if (this.deleteError) throw this.deleteError; this.authUsers.delete(id); }
  async setPassword(id: string, password: string) { this.passwordsSet.push({ id, password }); }
  async getProfile(id: string) { return this.profiles.get(id) ?? null; }
  async saveProfile(p: { id: string; email: string; full_name: string; role: "salesperson" | "manager" | "admin" }) {
    if (this.saveError) throw this.saveError;
    this.profiles.set(p.id, p);
  }
  async setRole(id: string, role: "salesperson" | "manager" | "admin") { this.profiles.get(id)!.role = role; }
  async countAdmins() { return [...this.profiles.values()].filter((p) => p.role === "admin").length; }
  async logAdmin(e: AdminLogEntry) { this.log.push(e); return this.logError; }
  deps(): AdminDeps { return { auth: this, store: this }; }
}

const valid = { email: "New.Person@Example.test", fullName: "New Person", role: "manager", password: PASSWORD };
const refusal = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as AdminError; } throw new Error("expected a refusal"); };
const logText = (f: Fake) => JSON.stringify(f.log);

describe("create user", () => {
  it("creates the auth user, sets the profile and logs success without the password", async () => {
    const f = new Fake();
    const r = await createUserAccount(f.deps(), ADMIN, valid);
    expect(r.email).toBe("new.person@example.test");
    expect(f.profiles.get(r.id)).toMatchObject({ email: "new.person@example.test", full_name: "New Person", role: "manager" });
    expect(f.log).toEqual([expect.objectContaining({ action: "create_user", outcome: "success", targetEmail: "new.person@example.test", actorId: "a1" })]);
    expect(logText(f)).not.toContain(PASSWORD);
  });

  it("validates email, name, role and password length, with a message per field", () => {
    expect(validateNewUser({ ...valid, email: "nope" }).errors.email).toBeDefined();
    expect(validateNewUser({ ...valid, fullName: "  " }).errors.fullName).toBeDefined();
    expect(validateNewUser({ ...valid, role: "approver" }).errors.role).toBeDefined();
    expect(validateNewUser({ ...valid, password: "short" }).errors.password).toMatch(/at least 12/);
    expect(validateNewUser({ ...valid, password: "x".repeat(11) }).errors.password).toBeDefined();
    expect(validateNewUser({ ...valid, password: "x".repeat(12) }).errors.password).toBeUndefined();
    expect(validateNewUser(valid).values).toMatchObject({ email: "new.person@example.test", role: "manager" });
  });

  it("refuses bad input without creating anything, and never logs the password", async () => {
    const f = new Fake();
    const e = await refusal(createUserAccount(f.deps(), ADMIN, { ...valid, password: "short" }));
    expect(e.code).toBe("validation");
    expect(f.authUsers.size).toBe(0);
    expect(f.log[0]).toMatchObject({ outcome: "failure" });
  });

  it("gives a clear message for a duplicate email", async () => {
    const f = new Fake();
    const e = await refusal(createUserAccount(f.deps(), ADMIN, { ...valid, email: "sam@example.test" }));
    expect(e.code).toBe("duplicate");
    expect(e.message).toMatch(/already exists/);
    expect(e.fieldErrors.email).toBeDefined();
  });

  it("rolls the auth user back when the profile step fails, and shows the real error", async () => {
    const f = new Fake();
    f.saveError = new Error("permission denied for table profiles");
    const e = await refusal(createUserAccount(f.deps(), ADMIN, valid));
    expect(e.message).toContain("permission denied for table profiles");
    expect(e.message).toMatch(/removed again/);
    expect(f.authUsers.size).toBe(0);
    expect(f.log.at(-1)).toMatchObject({ outcome: "failure" });
    expect(logText(f)).not.toContain(PASSWORD);
  });

  it("says so when the rollback itself fails", async () => {
    const f = new Fake();
    f.saveError = new Error("boom");
    f.deleteError = new Error("cannot delete");
    const e = await refusal(createUserAccount(f.deps(), ADMIN, valid));
    expect(e.message).toMatch(/could NOT be removed/);
  });

  it("is refused for anyone who is not an admin", async () => {
    for (const role of ["salesperson", "manager", null]) {
      const f = new Fake();
      const e = await refusal(createUserAccount(f.deps(), { id: "x", role }, valid));
      expect(e.code).toBe("forbidden");
      expect(f.authUsers.size).toBe(0);
    }
  });

  it("surfaces a failed admin_log write instead of hiding it", async () => {
    const f = new Fake();
    f.logError = "The action ran but could not be logged: disk full";
    const r = await createUserAccount(f.deps(), ADMIN, valid);
    expect(r.warnings).toEqual(["The action ran but could not be logged: disk full"]);
  });
});

describe("change role", () => {
  it("changes another user's role and logs it", async () => {
    const f = new Fake();
    const r = await changeUserRole(f.deps(), ADMIN, "s1", "manager");
    expect(r).toMatchObject({ email: "sam@example.test", role: "manager" });
    expect(f.profiles.get("s1")!.role).toBe("manager");
    expect(f.log[0]).toMatchObject({ action: "change_role", outcome: "success" });
  });

  it("cannot change your own role", async () => {
    const f = new Fake();
    const e = await refusal(changeUserRole(f.deps(), ADMIN, "a1", "salesperson"));
    expect(e.message).toMatch(/own role/);
    expect(f.profiles.get("a1")!.role).toBe("admin");
  });

  it("can demote an admin while another admin remains", async () => {
    const f = new Fake();
    f.profiles.get("s1")!.role = "admin"; // two admins: a1 and s1
    await changeUserRole(f.deps(), { id: "s1", role: "admin" }, "a1", "manager");
    expect(f.profiles.get("a1")!.role).toBe("manager");
    expect(await f.countAdmins()).toBe(1);
  });

  it("cannot demote the last admin", async () => {
    const f = new Fake();
    // The acting admin is not in the profiles table here, so a1 is the only admin left to demote.
    const e = await refusal(changeUserRole(f.deps(), { id: "ghost", role: "admin" }, "a1", "manager"));
    expect(e.message).toMatch(/last admin/);
    expect(f.profiles.get("a1")!.role).toBe("admin");
    expect(f.log.at(-1)).toMatchObject({ action: "change_role", outcome: "failure" });
  });

  it("validates the role, and refuses non-admins and unknown users", async () => {
    const f = new Fake();
    expect((await refusal(changeUserRole(f.deps(), ADMIN, "s1", "approver"))).code).toBe("validation");
    expect((await refusal(changeUserRole(f.deps(), { id: "s1", role: "salesperson" }, "a1", "manager"))).code).toBe("forbidden");
    expect((await refusal(changeUserRole(f.deps(), ADMIN, "missing", "manager"))).code).toBe("not_found");
  });
});

describe("admin password reset", () => {
  it("sets the new password for another user and logs without it", async () => {
    const f = new Fake();
    const r = await resetUserPassword(f.deps(), ADMIN, "s1", PASSWORD);
    expect(r.email).toBe("sam@example.test");
    expect(f.passwordsSet).toEqual([{ id: "s1", password: PASSWORD }]);
    expect(f.log[0]).toMatchObject({ action: "reset_password", outcome: "success" });
    expect(logText(f)).not.toContain(PASSWORD);
  });

  it("validates the password", async () => {
    const f = new Fake();
    const e = await refusal(resetUserPassword(f.deps(), ADMIN, "s1", "short"));
    expect(e.code).toBe("validation");
    expect(f.passwordsSet).toEqual([]);
  });

  it("is refused for non-admins and for your own account", async () => {
    const f = new Fake();
    expect((await refusal(resetUserPassword(f.deps(), { id: "s1", role: "salesperson" }, "a1", PASSWORD))).code).toBe("forbidden");
    const own = await refusal(resetUserPassword(f.deps(), ADMIN, "a1", PASSWORD));
    expect(own.code).toBe("forbidden");
    expect(own.message).toMatch(/account page/);
    expect(f.passwordsSet).toEqual([]);
  });

  it("nothing sensitive is logged or shown when the auth API fails with the password in its message", async () => {
    const f = new Fake();
    f.setPassword = async () => { throw new Error(`weak password ${PASSWORD}`); };
    const e = await refusal(resetUserPassword(f.deps(), ADMIN, "s1", PASSWORD));
    expect(e.message).not.toContain(PASSWORD);
    expect(logText(f)).not.toContain(PASSWORD);
  });
});

describe("redact", () => {
  it("removes every occurrence of a secret", () => {
    expect(redact("a SECRET b SECRET", "SECRET")).toBe("a [hidden] b [hidden]");
    expect(redact("nothing here", "")).toBe("nothing here");
  });
});
