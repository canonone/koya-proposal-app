"use client";

import clsx from "clsx";
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

/**
 * Side panel. From 1024px it is a normal card with a static title. Below that, the title is a button that
 * collapses the body (closed by default unless `defaultOpen`). The body stays in the DOM, so nothing reflows on load.
 */
export function Panel({ title, count, defaultOpen = false, children, id }: { title: ReactNode; count?: ReactNode; defaultOpen?: boolean; children: ReactNode; id?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = `${id ?? "panel"}-body`;
  return (
    <section id={id} className="rounded-card border border-slate-200 bg-white shadow-card">
      <h2 className="text-sm font-semibold text-slate-900">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={bodyId}
          className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-3 text-left lg:pointer-events-none lg:min-h-0 lg:px-5">
          <span className="flex items-center gap-2">{title}{count != null && <span className="num rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{count}</span>}</span>
          <ChevronDown className={clsx("size-4 text-slate-500 transition-transform lg:hidden", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      <div id={bodyId} className={clsx("border-t border-slate-100 p-4 lg:block lg:p-5", open ? "block" : "hidden")}>{children}</div>
    </section>
  );
}
