import clsx from "clsx";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary-600 text-white shadow-sm hover:bg-primary-700 disabled:hover:bg-primary-600",
  secondary: "border border-slate-300 bg-white text-slate-900 shadow-sm hover:bg-slate-50",
  danger: "bg-danger-600 text-white shadow-sm hover:bg-danger-700 disabled:hover:bg-danger-600",
  ghost: "text-slate-700 hover:bg-slate-100",
};
// Touch target: at least 44px tall below the sm breakpoint, denser on larger screens.
const SIZE: Record<ButtonSize, string> = {
  sm: "min-h-11 px-3 text-sm sm:min-h-8 sm:px-2.5 sm:text-[13px]",
  md: "min-h-11 px-4 text-sm sm:min-h-9",
  lg: "min-h-12 px-5 text-base sm:min-h-11",
};

/** Class string shared by <Button> and link-styled buttons (<Link className={buttonClass(...)}>). */
export const buttonClass = (variant: ButtonVariant = "primary", size: ButtonSize = "md", extra?: string) =>
  clsx(
    "inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-60",
    VARIANT[variant], SIZE[size], extra,
  );

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant; size?: ButtonSize; loading?: boolean; icon?: ReactNode;
};

export function Button({ variant = "primary", size = "md", loading, icon, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={buttonClass(variant, size, className)} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}
