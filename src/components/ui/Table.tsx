import clsx from "clsx";
import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";

/** Horizontal scroll on narrow screens; the header sticks inside the scroll box on desktop. */
export function TableWrap({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("overflow-x-auto rounded-card border border-slate-200 bg-white shadow-card", className)} {...rest}>
      {children}
    </div>
  );
}
export const Table = ({ className, ...rest }: HTMLAttributes<HTMLTableElement>) => (
  <table className={clsx("w-full border-collapse text-left text-sm", className)} {...rest} />
);
export const THead = ({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) => (
  <thead className={clsx("bg-slate-50 text-xs uppercase tracking-wide text-slate-600", className)} {...rest} />
);
export const TH = ({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th scope="col" className={clsx("sticky top-0 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-medium", className)} {...rest} />
);
export const TR = ({ className, ...rest }: HTMLAttributes<HTMLTableRowElement>) => (
  <tr className={clsx("border-b border-slate-100 align-top last:border-0 hover:bg-slate-50/60", className)} {...rest} />
);
export const TD = ({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={clsx("px-4 py-3 text-slate-800", className)} {...rest} />
);
