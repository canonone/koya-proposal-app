"use client";

import { useFormStatus } from "react-dom";
import { Button, type ButtonSize, type ButtonVariant } from "./ui/Button";

/** Submit button that disables itself and changes its label while the form's action runs. */
export function PendingButton({ label, pendingLabel, className, variant = "secondary", size = "sm" }: {
  label: string; pendingLabel: string; className?: string; variant?: ButtonVariant; size?: ButtonSize;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} loading={pending} className={className}>
      {pending ? pendingLabel : label}
    </Button>
  );
}
