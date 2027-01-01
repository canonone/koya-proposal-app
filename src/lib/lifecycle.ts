// Steps shown in the proposal stepper: Draft, Pending approval, Approved, Sent.
// Changes requested and Send failed are shown as a problem on the step that needs attention.

export type LifecycleState = "done" | "current" | "todo" | "problem";
export type LifecycleStep = { label: string; state: LifecycleState; note?: string };

const LABELS = ["Draft", "Pending approval", "Approved", "Sent"] as const;

export function lifecycleSteps(status: string): LifecycleStep[] {
  const mk = (states: LifecycleState[], notes: Record<number, string> = {}): LifecycleStep[] =>
    LABELS.map((label, i) => ({ label, state: states[i], ...(notes[i] ? { note: notes[i] } : {}) }));
  switch (status) {
    case "pending_approval": return mk(["done", "current", "todo", "todo"]);
    case "changes_requested": return mk(["done", "problem", "todo", "todo"], { 1: "Changes requested" });
    case "approved": return mk(["done", "done", "current", "todo"]);
    case "sending": return mk(["done", "done", "done", "current"], { 3: "Sending" });
    case "sent": return mk(["done", "done", "done", "done"]);
    case "send_failed": return mk(["done", "done", "done", "problem"], { 3: "Send failed" });
    default: return mk(["current", "todo", "todo", "todo"]); // draft and anything unknown
  }
}
