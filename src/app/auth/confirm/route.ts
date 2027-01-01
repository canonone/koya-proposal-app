import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_COOKIE, resolveConfirm } from "@/lib/auth/reset";

/**
 * Target of the link in the reset email. Only type=recovery is accepted, and the destination is always /reset-password
 * (an allow-list of one: a link cannot send the user anywhere else). The token is never logged.
 */
export async function GET(request: NextRequest) {
  const { ok, tokenHash, next } = resolveConfirm(request.nextUrl.searchParams);
  const fail = () => NextResponse.redirect(new URL("/forgot-password?notice=invalid_link", request.url));
  if (!ok) return fail();

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  if (error) {
    console.error(JSON.stringify({ level: "error", event: "password_recovery_verify_failed", status: error.status ?? null, code: error.code ?? null }));
    return fail();
  }
  const res = NextResponse.redirect(new URL(next, request.url));
  // Marks "this session came from a recovery link", so /reset-password cannot be opened with a normal sign-in.
  res.cookies.set(RECOVERY_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 15 * 60 });
  return res;
}
