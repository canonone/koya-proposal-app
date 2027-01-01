"use client";

import { useFormStatus } from "react-dom";

/** Submit button that disables itself and changes its label while the form's action runs. */
export function PendingButton({ label, pendingLabel, className }: { label: string; pendingLabel: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}
      className={className ?? "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 disabled:opacity-60"}>
      {pending ? pendingLabel : label}
    </button>
  );
}
