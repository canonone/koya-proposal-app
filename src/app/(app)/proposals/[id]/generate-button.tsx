"use client";

import { useFormStatus } from "react-dom";

export function GenerateButton() {
  const { pending } = useFormStatus();
  return (
    <div className="space-y-2">
      <button type="submit" disabled={pending} className="rounded bg-gray-900 px-4 py-2 text-white disabled:opacity-60">
        {pending ? "Generating... this can take up to a minute" : "Generate proposal"}
      </button>
      {pending && <p className="text-sm text-gray-600">Please keep this page open.</p>}
    </div>
  );
}
