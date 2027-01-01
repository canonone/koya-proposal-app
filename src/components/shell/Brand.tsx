import clsx from "clsx";

/** Original wordmark: a rounded-square K mark and "Koya Proposals". */
export function Brand({ className, light }: { className?: string; light?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <span aria-hidden className={clsx("grid size-8 place-items-center rounded-lg text-base font-bold", light ? "bg-white/15 text-white ring-1 ring-white/30" : "bg-primary-600 text-white")}>K</span>
      <span className={clsx("text-[15px] font-semibold tracking-tight", light ? "text-white" : "text-slate-900")}>Koya Proposals</span>
    </span>
  );
}
