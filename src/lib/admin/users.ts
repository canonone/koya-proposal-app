// User management for admins (pure logic; the auth API and the database are injected).
// Passwords are never logged, never stored in admin_log and never put in an error message.

import { validateNewPassword } from "../auth/password";
import { isRole, ROLES, type Role } from "../roles";

export type AdminActor = { id: string; role: string | null; email?: string };
export type Profile = { id: string; email: string; full_name: string; role: string };

export interface AdminAuthApi {
  /** Creates a confirmed auth user. Throws an Error (with `.code` when the provider gives one) on failure. */
  createUser(a: { email: string; password: string; fullName: string }): Promise<{ id: string }>;
  deleteUser(id: string): Promise<void>;
  setPassword(id: string, password: string): Promise<void>;
}
export type AdminLogEntry = { actorId: string; action: string; targetEmail: string | null; outcome: "success" | "failure"; message: string };
export interface AdminStore {
  getProfile(id: string): Promise<Profile | null>;
  /** Writes the profile row (the sign-up trigger normally created it). */
  saveProfile(p: { id: string; email: string; full_name: string; role: Role }): Promise<void>;
  setRole(id: string, role: Role): Promise<void>;
  countAdmins(): Promise<number>;
  /** Returns an error message when the log write fails, otherwise null. Never throws. */
  logAdmin(e: AdminLogEntry): Promise<string | null>;
}
export type AdminDeps = { auth: AdminAuthApi; store: AdminStore };

export type AdminErrorCode = "forbidden" | "validation" | "not_found" | "duplicate" | "failed";
export class AdminError extends Error {
  constructor(public code: AdminErrorCode, message: string, public fieldErrors: Record<string, string> = {}, public warnings: string[] = []) {
    super(message);
    this.name = "AdminError";
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_NAME = 100;

export type NewUserInput = { email: string; fullName: string; role: string; password: string };
export function validateNewUser(raw: NewUserInput): { values: { email: string; fullName: string; role: Role; password: string } | null; errors: Record<string, string> } {
  const email = raw.email.trim().toLowerCase();
  const fullName = raw.fullName.trim();
  const errors: Record<string, string> = {};
  if (!EMAIL_RE.test(email) || email.length > 200) errors.email = "Enter a valid email address.";
  if (!fullName) errors.fullName = "Enter the person's full name.";
  else if (fullName.length > MAX_NAME) errors.fullName = `The name must be at most ${MAX_NAME} characters.`;
  if (!isRole(raw.role)) errors.role = `Choose a role: ${ROLES.join(", ")}.`;
  const pw = validateNewPassword(raw.password);
  if (pw) errors.password = pw;
  if (Object.keys(errors).length) return { values: null, errors };
  return { values: { email, fullName, role: raw.role as Role, password: raw.password }, errors };
}

/** Removes a secret from text before it is logged or shown. */
export function redact(text: string, ...secrets: string[]): string {
  return secrets.filter(Boolean).reduce((t, s) => t.split(s).join("[hidden]"), text);
}

const isDuplicate = (e: unknown) => {
  const x = e as { code?: string; message?: string; status?: number };
  return x.code === "email_exists" || x.code === "user_already_exists" || /already (been )?registered|already exists/i.test(x.message ?? "");
};

type Ctx = { deps: AdminDeps; actor: AdminActor; warnings: string[] };

async function record(c: Ctx, action: string, target: string | null, outcome: "success" | "failure", message: string, ...secrets: string[]) {
  const err = await c.deps.store.logAdmin({ actorId: c.actor.id, action, targetEmail: target, outcome, message: redact(message, ...secrets) });
  if (err) c.warnings.push(err); // shown on the page, never swallowed
}

/** Every failure is written to admin_log, then thrown. */
async function refuse(c: Ctx, action: string, target: string | null, code: AdminErrorCode, message: string, fieldErrors: Record<string, string> = {}, ...secrets: string[]): Promise<never> {
  const safe = redact(message, ...secrets);
  await record(c, action, target, "failure", safe, ...secrets);
  throw new AdminError(code, safe, fieldErrors, c.warnings);
}

async function guard(c: Ctx, action: string, target: string | null) {
  if (c.actor.role !== "admin") await refuse(c, action, target, "forbidden", "Only an admin can manage users.");
}

// ------------------------------------------------------------- create user
export async function createUserAccount(deps: AdminDeps, actor: AdminActor, raw: NewUserInput): Promise<{ id: string; email: string; warnings: string[] }> {
  const c: Ctx = { deps, actor, warnings: [] };
  await guard(c, "create_user", raw.email.trim().toLowerCase() || null);
  const v = validateNewUser(raw);
  if (!v.values) {
    return refuse(c, "create_user", raw.email.trim().toLowerCase() || null, "validation", Object.values(v.errors)[0], v.errors, raw.password);
  }
  const { email, fullName, role, password } = v.values;

  let id: string;
  try {
    ({ id } = await deps.auth.createUser({ email, password, fullName }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (isDuplicate(e)) return refuse(c, "create_user", email, "duplicate", `A user with the email ${email} already exists.`, { email: "That email is already in use." }, password);
    return refuse(c, "create_user", email, "failed", `Could not create the user: ${msg}`, {}, password);
  }

  try {
    await deps.store.saveProfile({ id, email, full_name: fullName, role });
  } catch (e) {
    // Roll back: no half-created account (an auth user without the intended role).
    const msg = e instanceof Error ? e.message : String(e);
    let rollback = "The new user was removed again.";
    try { await deps.auth.deleteUser(id); } catch (d) {
      rollback = `The new user could NOT be removed (${d instanceof Error ? d.message : String(d)}); delete ${email} in the Supabase dashboard.`;
    }
    return refuse(c, "create_user", email, "failed", `Could not set the role on the profile: ${msg}. ${rollback}`, {}, password);
  }

  await record(c, "create_user", email, "success", `Created user ${email} with role ${role}`, password);
  return { id, email, warnings: c.warnings };
}

// ------------------------------------------------------------- change role
export async function changeUserRole(deps: AdminDeps, actor: AdminActor, targetId: string, rawRole: string): Promise<{ email: string; role: Role; warnings: string[] }> {
  const c: Ctx = { deps, actor, warnings: [] };
  await guard(c, "change_role", null);
  if (!isRole(rawRole)) return refuse(c, "change_role", null, "validation", `Choose a role: ${ROLES.join(", ")}.`);
  const role: Role = rawRole;
  let target: Profile | null;
  try { target = await deps.store.getProfile(targetId); } catch (e) {
    return refuse(c, "change_role", null, "failed", `Could not load the user: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!target) return refuse(c, "change_role", null, "not_found", "That user was not found.");
  if (target.id === actor.id) return refuse(c, "change_role", target.email, "forbidden", "You cannot change your own role.");
  if (target.role === role) return refuse(c, "change_role", target.email, "validation", `${target.email} is already ${role}.`);
  try {
    if (target.role === "admin" && role !== "admin" && (await deps.store.countAdmins()) <= 1) {
      return refuse(c, "change_role", target.email, "forbidden", "You cannot demote the last admin.");
    }
    await deps.store.setRole(target.id, role);
  } catch (e) {
    if (e instanceof AdminError) throw e;
    return refuse(c, "change_role", target.email, "failed", `Could not change the role: ${e instanceof Error ? e.message : String(e)}`);
  }
  await record(c, "change_role", target.email, "success", `Changed role of ${target.email} from ${target.role} to ${role}`);
  return { email: target.email, role, warnings: c.warnings };
}

// ---------------------------------------------------------- reset password
export async function resetUserPassword(deps: AdminDeps, actor: AdminActor, targetId: string, password: string): Promise<{ email: string; warnings: string[] }> {
  const c: Ctx = { deps, actor, warnings: [] };
  await guard(c, "reset_password", null);
  let target: Profile | null;
  try { target = await deps.store.getProfile(targetId); } catch (e) {
    return refuse(c, "reset_password", null, "failed", `Could not load the user: ${e instanceof Error ? e.message : String(e)}`, {}, password);
  }
  if (!target) return refuse(c, "reset_password", null, "not_found", "That user was not found.", {}, password);
  if (target.id === actor.id) return refuse(c, "reset_password", target.email, "forbidden", "Use your account page to change your own password.", {}, password);
  const pw = validateNewPassword(password);
  if (pw) return refuse(c, "reset_password", target.email, "validation", pw, { password: pw }, password);
  try {
    await deps.auth.setPassword(target.id, password);
  } catch (e) {
    return refuse(c, "reset_password", target.email, "failed", `Could not reset the password: ${e instanceof Error ? e.message : String(e)}`, {}, password);
  }
  await record(c, "reset_password", target.email, "success", `Reset the password of ${target.email}`, password);
  return { email: target.email, warnings: c.warnings };
}
