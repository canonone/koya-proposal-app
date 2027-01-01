"use server";

import { createClient } from "@/lib/supabase/server";
import { requestPasswordReset } from "@/lib/auth/reset";

export type ForgotState = { message?: string; rateLimited?: boolean };

/** Always returns the same message for any address (see requestPasswordReset). */
export async function forgotPassword(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = String(formData.get("email") ?? "");
  const supabase = await createClient();
  return requestPasswordReset(
    {
      // The reset email's link is built from the template in the Supabase dashboard (see the README), so no redirectTo here.
      sendReset: async (e) => {
        const { error } = await supabase.auth.resetPasswordForEmail(e);
        return { error: error ? { status: error.status, code: error.code, message: error.message } : null };
      },
      log: (line) => console.error(JSON.stringify(line)),
    },
    email,
  );
}
