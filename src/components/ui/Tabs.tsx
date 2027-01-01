import clsx from "clsx";
import Link from "next/link";

/** Link-based tabs (the active tab lives in the URL). */
export function Tabs({ tabs, label = "Sections" }: { tabs: { href: string; label: string; active: boolean }[]; label?: string }) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <Link key={t.label} href={t.href} aria-current={t.active ? "page" : undefined}
          className={clsx("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium",
            t.active ? "border-primary-600 text-primary-700" : "border-transparent text-slate-600 hover:text-slate-900")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
