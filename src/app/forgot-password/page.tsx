import { Suspense } from "react";
import { noticeFor } from "@/lib/auth/reset";
import { ForgotForm } from "./form";

async function Loaded({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  return <ForgotForm notice={noticeFor(typeof sp.notice === "string" ? sp.notice : undefined)} />;
}

export default function ForgotPasswordPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={null}>
      <Loaded searchParams={props.searchParams} />
    </Suspense>
  );
}
