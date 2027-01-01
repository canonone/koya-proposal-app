import { describe, expect, it, vi } from "vitest";
import { intake } from "./generation/fixtures";
import type { CallModel } from "./generation/types";
import { FakeDeliveryStore } from "./delivery/fake-store";
import { sendToClient, type DeliveryDeps } from "./delivery/service";
import { approveProposal, requestChanges, submitForApproval, type ApprovalDeps } from "./approval/service";
import { dismissFinding, makeVersionCurrent, regenerateSection, saveManualEdit, updateIntake, type Deps } from "./sections/service";
import { MANAGER, OTHER_SALESPERSON, OWNER } from "./sections/fake-store";
import { canOpenAdmin, canSeeAllProposals, defaultSalespersonName, isRole, mayPerform, personLabel, ROLES, type ProposalAction } from "./roles";
import { navLinks } from "./nav";
import { isPublicPath } from "./auth/paths";

const ADMIN = { id: "user-admin", role: "admin", email: "admin@example.test" };
const NOW = new Date("2027-01-02T10:00:00.000Z");

type Call = (actor: { id: string; role: string | null; email?: string }, store: FakeDeliveryStore) => Promise<unknown>;

/** Every server-side proposal action, run against a store where `owner` is the proposal's creator. */
function actions(): Record<string, { status: string; needs: ProposalAction; run: Call }> {
  const callModel = vi.fn<CallModel>(async () => { throw new Error("Claude must not be called"); });
  const sec = (s: FakeDeliveryStore): Deps => ({ store: s, callModel, now: () => NOW });
  const appr = (s: FakeDeliveryStore): ApprovalDeps => ({ store: s, now: () => NOW });
  const del = (s: FakeDeliveryStore): DeliveryDeps => ({ store: s, sendEmail: async () => { throw new Error("no email"); }, provider: "mailtrap", baseUrl: "https://x.test", now: () => NOW });
  return {
    edit: { status: "draft", needs: "edit", run: (a, s) => saveManualEdit(sec(s), a, "p1", "summary", "new text") },
    regenerate: { status: "draft", needs: "regenerate", run: (a, s) => regenerateSection(sec(s), a, "p1", "summary", "shorter") },
    undo: { status: "draft", needs: "edit", run: (a, s) => makeVersionCurrent(sec(s), a, "p1", "summary", 1) },
    dismiss: { status: "draft", needs: "dismiss", run: (a, s) => dismissFinding(sec(s), a, "p1", { section: "summary", type: "other_placeholder", key: "x" }, "") },
    intake: { status: "draft", needs: "edit", run: (a, s) => updateIntake(sec(s), a, "p1", { ...intake }) },
    submit: { status: "draft", needs: "submit", run: (a, s) => submitForApproval(appr(s), a, "p1") },
    approve: { status: "pending_approval", needs: "approve", run: (a, s) => approveProposal(appr(s), a, "p1", "ok") },
    reject: { status: "pending_approval", needs: "reject", run: (a, s) => requestChanges(appr(s), a, "p1", "please fix") },
    send: { status: "approved", needs: "send", run: (a, s) => sendToClient(del(s), a, "p1") },
  };
}

const codeOf = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? "error"; }
};

describe("role-by-action matrix (server-side refusals)", () => {
  const people = {
    // [actor, owns the proposal?]
    owner_salesperson: [OWNER, true],
    other_salesperson: [OTHER_SALESPERSON, false],
    manager: [MANAGER, false],
    admin: [ADMIN, false],
    admin_who_owns_it: [ADMIN, true], // e.g. a salesperson who was later made an admin
    manager_who_owns_it: [MANAGER, true],
  } as const;

  for (const [name, { status, run }] of Object.entries(actions())) {
    for (const [who, [actor, owns]] of Object.entries(people)) {
      const allowedByRole = (name === "approve" || name === "reject") ? actor.role === "manager" && !owns : actor.role === "salesperson" && owns;
      it(`${name}: ${who} is ${allowedByRole ? "not refused for role" : "refused"}`, async () => {
        const store = new FakeDeliveryStore(intake, status);
        if (owns) store.proposal.created_by = actor.id;
        const code = await codeOf(run(actor, store));
        if (allowedByRole) expect(code).not.toBe("forbidden");
        else expect(code).toBe("forbidden");
      });
    }
  }

  it("an admin changes nothing on any proposal: no events other than refusals, no patches", async () => {
    for (const [name, { status, run }] of Object.entries(actions())) {
      const store = new FakeDeliveryStore(intake, status);
      store.proposal.created_by = ADMIN.id;
      const seeded = store.events.length; // the fake store starts with one recorded approval
      await codeOf(run(ADMIN, store));
      expect(store.patches, name).toEqual([]);
      expect(store.proposal.status, name).toBe(status);
      expect(store.events.slice(seeded).every((e) => e.outcome === "failure"), name).toBe(true);
    }
  });
});

describe("role helpers", () => {
  it("knows exactly three roles", () => {
    expect([...ROLES]).toEqual(["salesperson", "manager", "admin"]);
    expect(isRole("approver")).toBe(false);
    expect(isRole("admin")).toBe(true);
  });

  it("mayPerform: only salespeople change proposals, only managers decide, admins do neither", () => {
    const all: ProposalAction[] = ["create", "add_material", "generate", "edit", "regenerate", "dismiss", "submit", "send", "approve", "reject"];
    for (const a of all) {
      expect(mayPerform("admin", a), `admin ${a}`).toBe(false);
      expect(mayPerform("salesperson", a), `salesperson ${a}`).toBe(a !== "approve" && a !== "reject");
      expect(mayPerform("manager", a), `manager ${a}`).toBe(a === "approve" || a === "reject");
    }
    expect(mayPerform(null, "create")).toBe(false);
  });

  it("visibility and admin access", () => {
    expect(canSeeAllProposals("salesperson")).toBe(false);
    expect(canSeeAllProposals("manager")).toBe(true);
    expect(canSeeAllProposals("admin")).toBe(true);
    expect(canOpenAdmin("manager")).toBe(false);
    expect(canOpenAdmin("admin")).toBe(true);
  });

  it("navigation: technical pages only for admins, approvals only for managers", () => {
    const hrefs = (r: string) => navLinks(r, 3).map((l) => l.href);
    expect(hrefs("salesperson")).toEqual(["/proposals", "/account"]);
    expect(hrefs("manager")).toEqual(["/proposals", "/approvals", "/account"]);
    expect(hrefs("admin")).toEqual(["/proposals", "/log", "/admin/usage", "/admin/users", "/account"]);
    expect(navLinks("manager", 3).find((l) => l.href === "/approvals")?.badge).toBe(3);
    expect(hrefs("manager")).not.toContain("/admin/users");
  });

  it("personLabel shows 'Full name (email)' and falls back to the email", () => {
    expect(personLabel("Ada Lovelace", "ada@example.test")).toBe("Ada Lovelace (ada@example.test)");
    expect(personLabel("ada@example.test", "ada@example.test")).toBe("ada@example.test");
    expect(personLabel("", "ada@example.test")).toBe("ada@example.test");
    expect(personLabel(null, null)).toBe("(unknown)");
  });

  it("the new-proposal form prefills the salesperson name from full_name, else the email", () => {
    expect(defaultSalespersonName("Ada Lovelace", "ada@example.test")).toBe("Ada Lovelace");
    expect(defaultSalespersonName("  ", "ada@example.test")).toBe("ada@example.test");
    expect(defaultSalespersonName(null, "ada@example.test")).toBe("ada@example.test");
  });

  it("the proxy lets signed-out users reach the reset pages and nothing else private", () => {
    for (const p of ["/login", "/forgot-password", "/reset-password", "/auth/confirm"]) expect(isPublicPath(p), p).toBe(true);
    for (const p of ["/proposals", "/account", "/admin/users", "/log", "/auth/confirm/x"]) expect(isPublicPath(p), p).toBe(false);
  });
});
