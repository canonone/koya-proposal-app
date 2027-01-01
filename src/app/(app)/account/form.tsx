"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { changePassword, type AccountState } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(changePassword, {});
  return (
    <Section title="Change password" description="Use at least 12 characters.">
      <form action={action} className="space-y-4">
        <Field label="New password (at least 12 characters)" htmlFor="password">
          <Input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm">
          <Input id="confirm" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
        </Field>
        {state.error && <Alert tone="error">{state.error}</Alert>}
        {state.ok && <Alert tone="success">{state.ok}</Alert>}
        <Button type="submit" loading={pending}>{pending ? "Saving..." : "Change password"}</Button>
      </form>
    </Section>
  );
}
