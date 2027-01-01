"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthShell } from "@/components/shell/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { forgotPassword, type ForgotState } from "./actions";

export function ForgotForm({ notice }: { notice: string | null }) {
  const [state, action, pending] = useActionState<ForgotState, FormData>(forgotPassword, {});
  return (
    <AuthShell title="Forgot password" description="Enter your email and we will send you a link to choose a new password."
      footer={<Link href="/login" className="font-medium text-primary-700 hover:underline">Back to sign in</Link>}>
      <form action={action} className="space-y-4">
        {notice && <Alert tone="error">{notice}</Alert>}
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" required autoComplete="email" />
        </Field>
        {state.message && <Alert tone={state.rateLimited ? "warning" : "success"}>{state.message}</Alert>}
        <Button type="submit" size="lg" loading={pending} className="w-full">{pending ? "Sending..." : "Send reset link"}</Button>
      </form>
    </AuthShell>
  );
}
