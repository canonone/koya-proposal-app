import clsx from "clsx";
import { Check, X } from "lucide-react";

export type StepState = "done" | "current" | "todo" | "problem";
export type StepItem = { label: string; state: StepState; note?: string };

/** Lifecycle stepper: horizontal on wide screens, compact on phones. `problem` marks changes requested / send failed. */
export function Stepper({ steps }: { steps: StepItem[] }) {
  return (
    <ol aria-label="Proposal progress" className="flex items-start gap-1 overflow-x-auto py-1">
      {steps.map((s, i) => (
        <li key={s.label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center" aria-current={s.state === "current" || s.state === "problem" ? "step" : undefined}>
          <div className="flex w-full items-center">
            <span className={clsx("h-0.5 flex-1", i === 0 ? "bg-transparent" : steps[i - 1].state === "done" ? "bg-primary-600" : "bg-slate-200")} />
            <span className={clsx("grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ring-2 ring-inset",
              s.state === "done" && "bg-primary-600 text-white ring-primary-600",
              s.state === "current" && "bg-white text-primary-700 ring-primary-600",
              s.state === "problem" && "bg-danger-50 text-danger-700 ring-danger-600",
              s.state === "todo" && "bg-white text-slate-500 ring-slate-300")}>
              {s.state === "done" ? <Check className="size-4" aria-hidden /> : s.state === "problem" ? <X className="size-4" aria-hidden /> : i + 1}
            </span>
            <span className={clsx("h-0.5 flex-1", i === steps.length - 1 ? "bg-transparent" : s.state === "done" ? "bg-primary-600" : "bg-slate-200")} />
          </div>
          <span className={clsx("text-xs leading-tight", s.state === "todo" ? "text-slate-600" : "font-medium text-slate-900")}>
            {s.label}
            <span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (current)" : s.state === "problem" ? " (needs attention)" : ""}</span>
          </span>
          {s.note && <span className="text-[11px] leading-tight text-danger-700">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}
