"use client";

import Link from "next/link";
import { useActionState } from "react";
import { AuthShell } from "@/components/shell/AuthShell";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { signIn, type LoginState } from "./actions";

export function LoginForm({ notice }: { notice: string | null }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  return (
    <AuthShell title="Sign in" description="Welcome back. Use your work email to continue.">
      <form action={action} className="space-y-4">
        {notice && <Alert tone="success">{notice}</Alert>}
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" required autoComplete="email" invalid={!!state.error} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" name="password" type="password" required autoComplete="current-password" invalid={!!state.error} />
        </Field>
        {state.error && <Alert tone="error">{state.error}</Alert>}
        <Button type="submit" size="lg" loading={pending} className="w-full">{pending ? "Signing in..." : "Sign in"}</Button>
        <p className="text-center text-sm"><Link href="/forgot-password" className="font-medium text-primary-700 underline-offset-2 hover:underline">Forgot password?</Link></p>
      </form>
    </AuthShell>
  );
}
