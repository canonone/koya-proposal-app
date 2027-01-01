"use client";

import { useActionState } from "react";
import { AuthShell } from "@/components/shell/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { resetPassword, type ResetState } from "./actions";

export function ResetForm() {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPassword, {});
  return (
    <AuthShell title="Choose a new password" description="Use at least 12 characters. You will sign in again afterwards.">
      <form action={action} className="space-y-4">
        <Field label="New password (at least 12 characters)" htmlFor="password">
          <Input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm">
          <Input id="confirm" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
        </Field>
        {state.error && <Alert tone="error">{state.error}</Alert>}
        <Button type="submit" size="lg" loading={pending} className="w-full">{pending ? "Saving..." : "Update password"}</Button>
      </form>
    </AuthShell>
  );
}
