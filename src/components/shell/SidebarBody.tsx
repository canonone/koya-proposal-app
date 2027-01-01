"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CheckSquare, FileText, LogOut, ScrollText, UserCircle, Users, type LucideIcon } from "lucide-react";
import { signOut } from "@/app/(bare)/login/actions";
import { RoleBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Brand } from "./Brand";
import { initials } from "./paths";

const ICONS: Record<string, LucideIcon> = {
  "/proposals": FileText, "/approvals": CheckSquare, "/log": ScrollText, "/admin/usage": BarChart3, "/admin/users": Users, "/account": UserCircle,
};

export type ShellLink = { href: string; label: string; badge?: number };
export type ShellUser = { name: string; email: string; role: string | null };

/** Brand, role-based navigation (from lib/nav.ts) and the user card. Used in the sidebar and in the mobile drawer. */
export function SidebarBody({ links, user }: { links: ShellLink[]; user: ShellUser | null }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-5 pb-4 pt-5"><Brand /></div>
      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {links.map((l) => {
          const Icon = ICONS[l.href] ?? FileText;
          const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
          return (
            <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}
              className={clsx("flex min-h-11 items-center gap-3 rounded-control px-3 text-sm font-medium lg:min-h-9",
                active ? "bg-primary-50 text-primary-700" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900")}>
              <Icon className={clsx("size-[18px] shrink-0", active ? "text-primary-600" : "text-slate-500")} aria-hidden />
              <span className="flex-1">{l.label}</span>
              {l.badge ? <span className="num rounded-full bg-warning-50 px-2 py-0.5 text-xs font-semibold text-warning-800 ring-1 ring-inset ring-warning-200" aria-label={`${l.badge} pending`}>{l.badge}</span> : null}
            </Link>
          );
        })}
      </nav>
      {user && (
        <div className="m-3 space-y-3 rounded-card border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center gap-3">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-100 text-sm font-semibold text-primary-700">{initials(user.name)}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
              <p className="truncate text-xs text-slate-600">{user.email}</p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600">Role <span className="sr-only">: {user.role}</span></span>
            <RoleBadge role={user.role} />
          </div>
          <form action={signOut}>
            <Button type="submit" variant="secondary" size="sm" className="w-full" icon={<LogOut className="size-4" aria-hidden />}>Sign out</Button>
          </form>
        </div>
      )}
    </div>
  );
}
