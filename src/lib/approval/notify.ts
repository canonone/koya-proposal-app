// Best-effort email to every manager when a proposal is submitted (step 5 follow-up).
// It never throws and never changes the proposal: a failure becomes an event and a structured server-log line.
// The event is stored as step "submit" with details.event = "notify_managers" (the step column only allows
// the values from migration 0001, and no migration is allowed for this feature).

import { buildManagerNotice } from "../email/template";
import type { SendEmail } from "../email/types";
import type { EventInput, ProposalRow } from "../sections/service";

export type Manager = { id: string; email: string | null; full_name?: string | null };

export type NotifyDeps = {
  sendEmail: SendEmail;
  /** APP_BASE_URL, used for the link to the proposal. */
  baseUrl: string;
  /** Every profile with role "manager". */
  listManagers(): Promise<Manager[]>;
  /** True when a notify_managers event already exists for this proposal and approval round. */
  alreadyNotified(proposalId: string, round: number): Promise<boolean>;
};

type LogEvent = (e: EventInput) => Promise<string | null>;

export const NOTIFY_EVENT = "notify_managers";

function serverLog(event: string, proposalId: string, message: string) {
  console.error(JSON.stringify({ level: "error", event, proposalId, message }));
}

export async function notifyManagers(
  deps: NotifyDeps, logEvent: LogEvent, actorId: string, p: ProposalRow, round: number,
): Promise<void> {
  const record = (outcome: "success" | "failure", message: string, details: Record<string, unknown>) =>
    logEvent({ proposalId: p.id, step: "submit", outcome, message, actorId, details: { event: NOTIFY_EVENT, round, ...details } });
  try {
    if (await deps.alreadyNotified(p.id, round)) return; // at most once per approval round

    const base = deps.baseUrl.replace(/\/+$/, "");
    if (!base) {
      const message = "Managers were not notified: APP_BASE_URL is not set, so the link cannot be built.";
      serverLog("notify_managers_failed", p.id, message);
      await record("failure", message, { sent: 0 });
      return;
    }

    const seen = new Set<string>();
    const managers = (await deps.listManagers()).filter((m) => {
      const email = (m.email ?? "").trim();
      if (!email || seen.has(email.toLowerCase())) return false;
      seen.add(email.toLowerCase());
      return true;
    });
    if (managers.length === 0) {
      await record("success", "No manager has an email address, so nobody was notified.", { sent: 0 });
      return;
    }

    const { subject, text, html } = buildManagerNotice({
      companyName: p.company_name ?? "", salespersonName: p.salesperson_name ?? "", link: `${base}/proposals/${p.id}`,
    });
    const errors: string[] = [];
    let sent = 0;
    for (const m of managers) {
      try {
        await deps.sendEmail({ to: (m.email as string).trim(), subject, text, html, idempotencyKey: `${p.id}-${round}-notify-${m.id}` });
        sent++;
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (errors.length === 0) {
      await record("success", `Notified ${sent} manager${sent === 1 ? "" : "s"} by email`, { sent });
    } else {
      const message = `Manager notification failed for ${errors.length} of ${managers.length} manager${managers.length === 1 ? "" : "s"}: ${[...new Set(errors)].join("; ")}`;
      serverLog("notify_managers_failed", p.id, message);
      await record("failure", message, { sent, failed: errors.length });
    }
  } catch (e) {
    const message = `Manager notification failed: ${e instanceof Error ? e.message : String(e)}`;
    serverLog("notify_managers_failed", p.id, message);
    try { await record("failure", message, { sent: 0 }); } catch { /* already logged above */ }
  }
}
