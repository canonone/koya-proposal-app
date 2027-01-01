import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ShellNav } from "@/components/shell/ShellNav";

/** Everything signed-in (proposals, approvals, log, admin, account) gets the app shell. The sign-in flow and /p/* live in (bare). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell nav={<Suspense fallback={null}><ShellNav /></Suspense>}>{children}</AppShell>;
}
