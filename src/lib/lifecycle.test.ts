import { describe, expect, it } from "vitest";
import { lifecycleSteps } from "./lifecycle";

const states = (s: string) => lifecycleSteps(s).map((x) => x.state);

describe("proposal lifecycle stepper", () => {
  it("always has the four steps", () => {
    expect(lifecycleSteps("draft").map((s) => s.label)).toEqual(["Draft", "Pending approval", "Approved", "Sent"]);
  });
  it("maps each status to a step state", () => {
    expect(states("draft")).toEqual(["current", "todo", "todo", "todo"]);
    expect(states("pending_approval")).toEqual(["done", "current", "todo", "todo"]);
    expect(states("approved")).toEqual(["done", "done", "current", "todo"]);
    expect(states("sent")).toEqual(["done", "done", "done", "done"]);
    expect(states("mystery")).toEqual(["current", "todo", "todo", "todo"]);
  });
  it("shows changes requested and send failed as problems with a note", () => {
    expect(lifecycleSteps("changes_requested")[1]).toEqual({ label: "Pending approval", state: "problem", note: "Changes requested" });
    expect(lifecycleSteps("send_failed")[3]).toEqual({ label: "Sent", state: "problem", note: "Send failed" });
    expect(lifecycleSteps("sending")[3]).toMatchObject({ state: "current", note: "Sending" });
  });
});
