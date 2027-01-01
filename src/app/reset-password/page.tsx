import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { RECOVERY_COOKIE } from "@/lib/auth/reset";
import { ResetForm } from "./form";

async function Gate() {
  // Needs the recovery session created by /auth/confirm; anything else goes back to the request page.
  const jar = await cookies();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !jar.get(RECOVERY_COOKIE)) redirect("/forgot-password?notice=invalid_link");
  return <ResetForm />;
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}
