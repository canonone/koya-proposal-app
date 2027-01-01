"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}
      className="rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900 print:hidden">
      Print / Save as PDF
    </button>
  );
}
