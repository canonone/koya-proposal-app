import { canOpenAdmin, isManager } from "./roles";

export type NavLink = { href: string; label: string; badge?: number };

/** The links each role sees. Technical pages (log, usage, users) are for admins only. */
export function navLinks(role: string | null | undefined, pendingApprovals = 0): NavLink[] {
  const links: NavLink[] = [{ href: "/proposals", label: "Proposals" }];
  if (isManager(role)) links.push({ href: "/approvals", label: "Approvals", badge: pendingApprovals });
  if (canOpenAdmin(role)) {
    links.push({ href: "/log", label: "Log" }, { href: "/admin/usage", label: "Usage" }, { href: "/admin/users", label: "Users" });
  }
  links.push({ href: "/account", label: "Account" });
  return links;
}
