"use client";

import { useActionState } from "react";
import { Lock } from "lucide-react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { unlockAction, type ReplyState } from "./actions";

/** Shown instead of the proposal when the link needs its access code. Nothing from the proposal is rendered until it is unlocked. */
export function UnlockForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ReplyState, FormData>(unlockAction, null);
  return (
    <div className="mx-auto max-w-md rounded-card border border-slate-200 bg-white p-6 shadow-card sm:p-8">
      <div className="flex items-center gap-2 text-slate-900">
        <Lock className="size-5 text-slate-500" aria-hidden />
        <h1 className="text-xl font-semibold tracking-tight">Enter your access code</h1>
      </div>
      <p className="mt-2 text-sm text-slate-600">Your proposal is protected. The code is in the email we sent you with this link.</p>
      <form action={action} className="mt-5 space-y-4">
        <input type="hidden" name="token" value={token} />
        <Field label="Access code" htmlFor="access-code">
          <Input id="access-code" name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} required maxLength={40}
            className="font-mono uppercase tracking-widest" />
        </Field>
        {state && !state.ok && <Alert tone="error">{state.message}</Alert>}
        <Button type="submit" loading={pending} className="w-full">Open proposal</Button>
      </form>
    </div>
  );
}
