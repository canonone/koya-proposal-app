"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { acceptProposal, commentOnProposal, type ReplyResult } from "@/lib/delivery/client-reply";
import { createReplyStore } from "@/lib/delivery/reply-store";
import { sendEmail } from "@/lib/email/send";
import { createDeliveryStore } from "@/lib/delivery/store";
import { getLinkSecret } from "@/lib/delivery/link-secret";
import { UNLOCK_COOKIE, UNLOCK_SECONDS, unlockWithCode, WRONG_CODE } from "@/lib/delivery/link-code";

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
    const secret = getLinkSecret();
    const cookie = (await cookies()).get(UNLOCK_COOKIE)?.value;
    const deps = {
      store: createReplyStore(), sendEmail, baseUrl: process.env.APP_BASE_URL ?? "", schedule: (fn: () => Promise<void>) => after(fn),
      access: secret ? { secret, cookie } : undefined, // the same cookie the page checks
    };
    const result = intent === "accept" ? await acceptProposal(deps, token, comment) : await commentOnProposal(deps, token, comment);
    if (result.ok && /^[A-Za-z0-9_-]{16,200}$/.test(token)) revalidatePath(`/p/${token}`);
    return result;
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "client_reply_action_failed", message: e instanceof Error ? e.message : String(e) }));
    return { ok: false, message: "Your reply could not be saved because of a problem on our side. Please try again later or contact Koya Talent." };
  }
}

/**
 * Checks the access code from the email. A wrong code waits about a second and gets one generic message.
 * On success an httpOnly cookie (24 hours, only for this link's path) is set and the page reloads unlocked.
 */
export async function unlockAction(_prev: ReplyState, formData: FormData): Promise<ReplyState> {
  const token = String(formData.get("token") ?? "");
  const code = String(formData.get("code") ?? "").slice(0, 64);
  const secret = getLinkSecret();
  let cookieValue: string | null = null;
  try {
    if (secret) {
      const r = await unlockWithCode(createDeliveryStore(), secret, token, code);
      if (r.ok) cookieValue = r.cookie;
    }
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "link_unlock_failed", message: e instanceof Error ? e.message : String(e) }));
    return { ok: false, message: "The code could not be checked right now. Please try again in a moment." };
  }
  if (!cookieValue) {
    await new Promise((resolve) => setTimeout(resolve, 1000)); // slows down guessing
    return { ok: false, message: WRONG_CODE };
  }
  (await cookies()).set(UNLOCK_COOKIE, cookieValue, {
    httpOnly: true, secure: true, sameSite: "lax", path: `/p/${token}`, maxAge: UNLOCK_SECONDS,
  });
  redirect(`/p/${token}`);
}
