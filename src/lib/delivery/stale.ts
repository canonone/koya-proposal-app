// What to show for a proposal that is in 'sending' (pure, so the 5-minute rule is testable).
// It matches the SQL claim function: a claim can be taken over only when it is OLDER than 5 minutes.
import { STALE_MS } from "./service";

export type SendProgress =
  | { kind: "none" }
  | { kind: "in_progress" }
  | { kind: "stale"; minutes: number };

export function sendProgress(status: string, updatedAt: string | null | undefined, now: Date): SendProgress {
  if (status !== "sending") return { kind: "none" };
  const started = updatedAt ? new Date(updatedAt).getTime() : NaN;
  if (Number.isNaN(started)) return { kind: "in_progress" };
  const elapsed = now.getTime() - started;
  if (elapsed > STALE_MS) return { kind: "stale", minutes: Math.floor(elapsed / 60_000) };
  return { kind: "in_progress" };
}

export function staleMessage(minutes: number, canRetry: boolean): string {
  return `A send started ${minutes} minute${minutes === 1 ? "" : "s"} ago and may be stuck. ${canRetry ? "You can retry now." : "The salesperson who owns it can retry now."}`;
}
