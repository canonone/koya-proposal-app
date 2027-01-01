// Roles. Each person has exactly one.
//  - salesperson: creates and works on their OWN proposals (generate, edit, regenerate, submit, send).
//  - manager:     sees ALL proposals; approves or requests changes. Cannot create proposals.
//  - admin:       sees all proposals READ-ONLY, all logs and usage, and manages users. Cannot change any proposal.

export const ROLES = ["salesperson", "manager", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** Actions that change a proposal. The server checks these; the UI only hides buttons. */
export type ProposalAction =
  | "create" | "add_material" | "generate" | "edit" | "regenerate" | "dismiss" | "submit" | "send" | "approve" | "reject";

const ALLOWED: Record<Role, readonly ProposalAction[]> = {
  salesperson: ["create", "add_material", "generate", "edit", "regenerate", "dismiss", "submit", "send"],
  manager: ["approve", "reject"],
  admin: [], // read-only on proposals
};

export function mayPerform(role: string | null | undefined, action: ProposalAction): boolean {
  return isRole(role) && ALLOWED[role].includes(action);
}

/** Reads every proposal (row-level security uses the same rule: the SQL function is_approver()). */
export const canSeeAllProposals = (role: string | null | undefined) => role === "manager" || role === "admin";
export const canOpenAdmin = (role: string | null | undefined) => role === "admin";
export const isManager = (role: string | null | undefined) => role === "manager";

/** "Full name (email)"; just the email when there is no distinct name. */
export function personLabel(fullName: string | null | undefined, email: string | null | undefined): string {
  const n = (fullName ?? "").trim();
  const e = (email ?? "").trim();
  if (!n || n === e) return e || "(unknown)";
  return e ? `${n} (${e})` : n;
}

/** Prefill for "Salesperson name": the profile's full name, else the email. */
export function defaultSalespersonName(fullName: string | null | undefined, email: string | null | undefined): string {
  return (fullName ?? "").trim() || (email ?? "").trim();
}
