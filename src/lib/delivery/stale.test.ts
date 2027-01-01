import { describe, expect, it } from "vitest";
import { sendProgress, staleMessage } from "./stale";

const NOW = new Date("2027-01-02T10:00:00.000Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

describe("stale send banner rule", () => {
  it("4 minutes: a send is in progress, no retry", () => expect(sendProgress("sending", ago(4), NOW)).toEqual({ kind: "in_progress" }));
  it("exactly 5 minutes: still in progress (the claim needs it to be OLDER than 5 minutes)", () =>
    expect(sendProgress("sending", ago(5), NOW)).toEqual({ kind: "in_progress" }));
  it("6 minutes: stale, with the minutes", () => expect(sendProgress("sending", ago(6), NOW)).toEqual({ kind: "stale", minutes: 6 }));
  it("rounds the minutes down", () => expect(sendProgress("sending", new Date(NOW.getTime() - 7.9 * 60_000).toISOString(), NOW)).toEqual({ kind: "stale", minutes: 7 }));
  it("other statuses show nothing", () => {
    for (const s of ["approved", "sent", "send_failed", "draft"]) expect(sendProgress(s, ago(30), NOW)).toEqual({ kind: "none" });
  });
  it("an unreadable time is treated as in progress, not stuck", () => expect(sendProgress("sending", "nonsense", NOW)).toEqual({ kind: "in_progress" }));
  it("the message names the minutes and offers retry to the owner only", () => {
    expect(staleMessage(6, true)).toBe("A send started 6 minutes ago and may be stuck. You can retry now.");
    expect(staleMessage(1, true)).toContain("1 minute ago");
    expect(staleMessage(6, false)).not.toContain("You can retry now");
  });
});
