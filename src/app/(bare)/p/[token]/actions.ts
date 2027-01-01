"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { acceptProposal, commentOnProposal, type ReplyResult } from "@/lib/delivery/client-reply";
import { createReplyStore } from "@/lib/delivery/reply-store";
import { sendEmail } from "@/lib/email/send";

export type ReplyState = ReplyResult | null;

/**
 * Public server action for the client page. No login: the token is validated inside the service,
 * which accepts a reply only for a proposal whose status is "sent". It never throws to the browser.
 */
export async function replyAction(_prev: ReplyState, formData: FormData): Promise<ReplyState> {
  const token = String(formData.get("token") ?? "");
  const intent = String(formData.get("intent") ?? "");
  const comment = String(formData.get("comment") ?? "");
  try {
    const deps = { store: createReplyStore(), sendEmail, baseUrl: process.env.APP_BASE_URL ?? "", schedule: (fn: () => Promise<void>) => after(fn) };
    const result = intent === "accept" ? await acceptProposal(deps, token, comment) : await commentOnProposal(deps, token, comment);
    if (result.ok && /^[A-Za-z0-9_-]{16,200}$/.test(token)) revalidatePath(`/p/${token}`);
    return result;
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "client_reply_action_failed", message: e instanceof Error ? e.message : String(e) }));
    return { ok: false, message: "Your reply could not be saved because of a problem on our side. Please try again later or contact Koya Talent." };
  }
}
