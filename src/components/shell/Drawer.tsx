"use client";

import { Suspense, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Closes the drawer when the route changes (link click, back button). Lives in its own Suspense boundary. */
function CloseOnNavigate({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const first = useRef(pathname);
  useEffect(() => { if (pathname !== first.current) onClose(); }, [pathname, onClose]);
  return null;
}

/** Slide-over dialog: focus is trapped while open, Escape closes, focus returns to the trigger, page scroll is locked. */
export function Drawer({ onClose, returnFocusTo, children }: { onClose: () => void; returnFocusTo: RefObject<HTMLElement | null>; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = returnFocusTo.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panel.current.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !panel.current.contains(active))) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      trigger?.focus();
    };
  }, [onClose, returnFocusTo]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden" data-app-shell>
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Menu"
        className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col bg-white shadow-pop">
        <button type="button" onClick={onClose} aria-label="Close menu"
          className="absolute right-2 top-2 grid size-11 place-items-center rounded-control text-slate-600 hover:bg-slate-100">
          <X className="size-5" aria-hidden />
        </button>
        <Suspense fallback={null}><CloseOnNavigate onClose={onClose} /></Suspense>
        {children}
      </div>
    </div>
  );
}
