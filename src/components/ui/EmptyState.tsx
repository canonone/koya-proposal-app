import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      {Icon && <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-primary-50 text-primary-600"><Icon className="size-5" aria-hidden /></div>}
      <p className="font-semibold text-slate-900">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-slate-600">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
