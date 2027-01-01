import { Suspense } from "react";
import { noticeFor } from "@/lib/auth/reset";
import { LoginForm } from "./login-form";

async function Loaded({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const code = typeof sp.notice === "string" ? sp.notice : undefined;
  // The notice text comes from a fixed list keyed by a short code, never from the URL itself.
  return <LoginForm notice={noticeFor(code)} />;
}

export default function LoginPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={null}>
      <Loaded searchParams={props.searchParams} />
    </Suspense>
  );
}
