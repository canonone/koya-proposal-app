"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function PrintButton() {
  return (
    <Button type="button" variant="secondary" onClick={() => window.print()} icon={<Printer className="size-4" aria-hidden />} className="print:hidden">
      Print / Save as PDF
    </Button>
  );
}
