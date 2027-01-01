"use client";

import { useActionState, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Alert, Button, Field, Textarea } from "@/components/ui";
import { replyAction, type ReplyState } from "./actions";

const MAX = 1000;

/** Accept button and optional comment box for the client. Comments are plain text; the server escapes and limits them. */
export function ReplyForm({ token, accepted, acceptedOn, commentsLeft }: { token: string; accepted: boolean; acceptedOn: string | null; commentsLeft: number }) {
  const [state, action, pending] = useActionState<ReplyState, FormData>(replyAction, null);
  const [text, setText] = useState("");
  const done = accepted || state?.accepted === true;
  return (
    <section aria-labelledby="reply-title" className="mt-6 rounded-card border border-slate-200 bg-white p-5 shadow-card sm:p-8 print:hidden">
      <h2 id="reply-title" className="text-lg font-semibold tracking-tight text-slate-900">Your response</h2>
      {done ? (
        <p className="mt-2 flex items-center gap-2 text-sm font-medium text-success-700">
          <CheckCircle2 className="size-4" aria-hidden />
          {acceptedOn ? `You accepted this proposal on ${acceptedOn}.` : "You have accepted this proposal."}
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-600">Happy with the proposal? Accept it below, or leave a comment for the Koya Talent team.</p>
      )}
      <form action={action} className="mt-4 space-y-3">
        <input type="hidden" name="token" value={token} />
        {commentsLeft > 0 && (
          <Field label="Comment (optional)" htmlFor="client-comment" hint={`${text.length} / ${MAX} characters`}>
            <Textarea id="client-comment" name="comment" rows={4} maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="Questions, changes you would like, or anything else." />
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          {!done && <Button type="submit" name="intent" value="accept" loading={pending}>Accept proposal</Button>}
          {commentsLeft > 0 && <Button type="submit" name="intent" value="comment" variant="secondary" loading={pending}>Send comment</Button>}
        </div>
        {state && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      </form>
    </section>
  );
}
