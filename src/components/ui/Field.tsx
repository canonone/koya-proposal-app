import clsx from "clsx";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const controlClass = (invalid?: boolean) =>
  clsx(
    "block w-full rounded-control border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400",
    "min-h-11 sm:min-h-10 disabled:bg-slate-50 disabled:text-slate-500",
    invalid ? "border-danger-600" : "border-slate-300 hover:border-slate-400",
  );

/** Label + control + hint + error. The control is a child, so existing names, ids and defaults are untouched. */
export function Field({ label, htmlFor, hint, error, required, children, className }: {
  label: ReactNode; htmlFor?: string; hint?: ReactNode; error?: string | null; required?: boolean; children: ReactNode; className?: string;
}) {
  return (
    <div className={clsx("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">
        {label}
        {required && <span className="ml-0.5 text-danger-600" aria-hidden>*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-slate-600">{hint}</p>}
      {error && <p role="alert" className="text-xs font-medium text-danger-700">{error}</p>}
    </div>
  );
}

export function Input({ invalid, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input aria-invalid={invalid || undefined} className={clsx(controlClass(invalid), className)} {...rest} />;
}
export function Textarea({ invalid, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea aria-invalid={invalid || undefined} className={clsx(controlClass(invalid), "min-h-24", className)} {...rest} />;
}
export function Select({ invalid, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return <select aria-invalid={invalid || undefined} className={clsx(controlClass(invalid), className)} {...rest}>{children}</select>;
}
