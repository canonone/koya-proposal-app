import clsx from "clsx";
import type { ReactNode } from "react";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "primary";
const TONE: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  info: "bg-info-50 text-info-700 ring-info-200",
  success: "bg-success-50 text-success-700 ring-success-200",
  warning: "bg-warning-50 text-warning-800 ring-warning-200",
  danger: "bg-danger-50 text-danger-700 ring-danger-200",
  primary: "bg-primary-50 text-primary-700 ring-primary-200",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", TONE[tone], className)}>
      {children}
    </span>
  );
}

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_approval: { label: "Pending approval", tone: "warning" },
  changes_requested: { label: "Changes requested", tone: "danger" },
  approved: { label: "Approved", tone: "success" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "primary" },
  send_failed: { label: "Send failed", tone: "danger" },
};
export const statusLabel = (s: string) => STATUS[s]?.label ?? s.replace(/_/g, " ");

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status.replace(/_/g, " "), tone: "neutral" as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

const ROLE: Record<string, { label: string; tone: Tone }> = {
  salesperson: { label: "Salesperson", tone: "info" },
  manager: { label: "Manager", tone: "primary" },
  admin: { label: "Admin", tone: "neutral" },
};
export function RoleBadge({ role }: { role: string | null | undefined }) {
  const r = (role && ROLE[role]) || { label: role || "No role", tone: "neutral" as Tone };
  return <Badge tone={r.tone}>{r.label}</Badge>;
}
