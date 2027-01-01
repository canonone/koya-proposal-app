// Error lifecycle: proposals.last_error is cleared when the SAME step next succeeds.
// A success in another step leaves it alone, so an unresolved failure is never hidden by unrelated work.

export type LastError = { step?: string; message?: string; at?: string } | null | undefined;

/** Steps that resolve each other: approve and request-changes are the same decision. */
const SAME_STEP: Record<string, string[]> = {
  approve: ["approve", "reject"],
  reject: ["approve", "reject"],
};

/** True when a success in `successStep` resolves `current`. */
export function isClearedBy(current: LastError, successStep: string): boolean {
  if (!current?.step) return false;
  return (SAME_STEP[successStep] ?? [successStep]).includes(current.step);
}

/** A patch fragment to spread into an update: `{ last_error: null }` when it should clear, else nothing. */
export function clearLastError(current: LastError, successStep: string): { last_error: null } | Record<string, never> {
  return isClearedBy(current, successStep) ? { last_error: null } : {};
}

/** "2027-01-02 10:00 UTC" for the banner. Falls back to the raw text when it is not a date. */
export function formatUtc(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
