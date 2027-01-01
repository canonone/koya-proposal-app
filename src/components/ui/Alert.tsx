import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type { ReactNode } from "react";

export type AlertTone = "info" | "success" | "warning" | "error";
const STYLE: Record<AlertTone, { box: string; icon: typeof Info; iconCls: string }> = {
  info: { box: "border-info-200 bg-info-50 text-slate-900", icon: Info, iconCls: "text-info-700" },
  success: { box: "border-success-200 bg-success-50 text-slate-900", icon: CheckCircle2, iconCls: "text-success-700" },
  warning: { box: "border-warning-200 bg-warning-50 text-slate-900", icon: AlertTriangle, iconCls: "text-warning-800" },
  error: { box: "border-danger-200 bg-danger-50 text-slate-900", icon: XCircle, iconCls: "text-danger-700" },
};

/** Errors use role="alert"; the rest use role="status". Text stays dark on the tint for AA contrast. */
export function Alert({ tone = "info", title, children, className, actions }: {
  tone?: AlertTone; title?: ReactNode; children?: ReactNode; className?: string; actions?: ReactNode;
}) {
  const s = STYLE[tone];
  const Icon = s.icon;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={clsx("flex gap-3 rounded-card border p-3.5 text-sm sm:p-4", s.box, className)}>
      <Icon className={clsx("mt-0.5 size-5 shrink-0", s.iconCls)} aria-hidden />
      <div className="min-w-0 flex-1 space-y-1 whitespace-pre-line break-words">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-slate-800">{children}</div>}
        {actions && <div className="pt-1">{actions}</div>}
      </div>
    </div>
  );
}
