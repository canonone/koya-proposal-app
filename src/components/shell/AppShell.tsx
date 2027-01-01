"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Brand } from "./Brand";
import { Drawer } from "./Drawer";

/**
 * The signed-in shell: sidebar (desktop) or top bar and drawer (mobile and tablet). `nav` is the server-rendered
 * sidebar body. The sign-in flow, /auth/* and /p/* are in the (bare) route group, so they never get this shell.
 */
export function AppShell({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  return (
    <div className="min-h-screen">
      <aside data-app-shell aria-label="Sidebar" className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-200 bg-white lg:block">
        {nav}
      </aside>
      <header data-app-shell className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
        <Brand />
        <button ref={trigger} type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} aria-haspopup="dialog"
          className="-mr-2 grid size-11 place-items-center rounded-control text-slate-700 hover:bg-slate-100">
          <Menu className="size-5" aria-hidden />
        </button>
      </header>
      {open && <Drawer onClose={close} returnFocusTo={trigger}>{nav}</Drawer>}
      <div className="lg:pl-64 print:pl-0">
        <div className="mx-auto w-full max-w-[1200px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8 print:max-w-none print:p-0">{children}</div>
      </div>
    </div>
  );
}
