"use client";

import { Sparkles } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";

export function GenerateButton() {
  const { pending } = useFormStatus();
  return (
    <div className="space-y-2">
      <Button type="submit" loading={pending} icon={pending ? undefined : <Sparkles className="size-4" aria-hidden />}>
        {pending ? "Generating... this can take up to a minute" : "Generate proposal"}
      </Button>
      {pending && <p className="text-sm text-slate-600">Please keep this page open.</p>}
    </div>
  );
}
