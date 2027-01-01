import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { Brand } from "./Brand";

/** Sign-in flow layout: a centred card on phones, a split layout with a brand panel from 1024px. */
export function AuthShell({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside aria-hidden className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-primary-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-primary-500/20 blur-3xl" />
        <Brand light className="relative" />
        <div className="relative max-w-md space-y-6">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">From discovery call to signed proposal, in one place.</h2>
          <ul className="space-y-3 text-slate-200">
            {["Draft a full proposal from your call notes", "Review and approve with a clear paper trail", "Send a clean, printable page to the client"].map((t) => (
              <li key={t} className="flex items-start gap-3 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-primary-200" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-400">Koya Proposals</p>
      </aside>
      <main className="flex items-center justify-center bg-slate-50 px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm space-y-6">
          <div className="lg:hidden"><Brand /></div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
            {description && <p className="text-sm text-slate-600">{description}</p>}
          </div>
          <div className="space-y-4 rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-6">{children}</div>
          {footer && <div className="text-center text-sm text-slate-600">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
