// In-memory SectionStore for unit tests. It mimics the SQL functions in migration 0002:
// each write is serialised (the row lock) and the "one current row per section" index is enforced.
import { SECTION_KEYS, SECTION_TITLES, type Finding, type IntakeData, type MaterialData } from "../generation/types";
import type { ApprovalStore } from "../approval/service";
import type { EventInput, ProposalRow, SectionRow, SectionStore } from "./service";

export const OWNER = { id: "user-owner", role: "salesperson" };
export const OTHER_SALESPERSON = { id: "user-other", role: "salesperson" };
export const APPROVER = { id: "user-approver", role: "approver", email: "approver@example.test" };
export const APPROVER_2 = { id: "user-approver-2", role: "approver", email: "approver2@example.test" };

export class FakeStore implements SectionStore, ApprovalStore {
  proposal: ProposalRow;
  sections: SectionRow[] = [];
  materials: MaterialData[] = [];
  events: EventInput[] = [];
  patches: Record<string, unknown>[] = [];
  sectionWrites = 0;
  failNextSave: Error | null = null;
  protected lock: Promise<unknown> = Promise.resolve();
  private clock = 0;

  constructor(intake: IntakeData, status = "draft", gaps: Finding[] = []) {
    this.proposal = {
      ...intake, id: "p1", created_by: OWNER.id, status, gaps,
      approval_round: 0, approved_by: null, approved_at: null, approval_comment: null,
    };
    for (const key of SECTION_KEYS) {
      this.sections.push(this.row(key, 1, `Original ${key} text.`, true, "generated"));
    }
  }

  private row(key: string, version: number, content: string, current: boolean, source: string, instruction: string | null = null): SectionRow {
    return {
      id: `s-${key}-${version}`, proposal_id: "p1", section_key: key, title: SECTION_TITLES[key as keyof typeof SECTION_TITLES],
      content, version, is_current: current, source, instruction, created_at: new Date(1_700_000_000_000 + this.clock++ * 1000).toISOString(),
    };
  }
  protected serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }
  private assertOneCurrent(key: string) {
    const n = this.sections.filter((s) => s.section_key === key && s.is_current).length;
    if (n > 1) throw new Error(`duplicate key value violates unique constraint "proposal_sections_one_current" (${key})`);
  }

  current(key: string) { return this.sections.find((s) => s.section_key === key && s.is_current)!; }
  versions(key: string) { return this.sections.filter((s) => s.section_key === key).map((s) => s.version).sort((a, b) => a - b); }
  snapshot(key: string) { return JSON.stringify(this.sections.filter((s) => s.section_key === key)); }

  async getProposal() { return { ...this.proposal }; }
  async getCurrentSections() { return this.sections.filter((s) => s.is_current).map((s) => ({ ...s })); }
  async getMaterials() { return this.materials; }

  saveVersion(a: Parameters<SectionStore["saveVersion"]>[0]) {
    return this.serial(async () => {
      await Promise.resolve(); // let a concurrent caller interleave if there were no lock
      if (this.failNextSave) { const e = this.failNextSave; this.failNextSave = null; throw e; }
      this.sectionWrites++;
      const next = Math.max(0, ...this.sections.filter((s) => s.section_key === a.key).map((s) => s.version)) + 1;
      for (const s of this.sections) if (s.section_key === a.key && s.is_current) s.is_current = false;
      const row = this.row(a.key, next, a.content, true, a.source, a.instruction);
      this.sections.push(row);
      this.assertOneCurrent(a.key);
      return { ...row };
    });
  }
  setCurrentVersion(_p: string, key: string, version: number) {
    return this.serial(async () => {
      const target = this.sections.find((s) => s.section_key === key && s.version === version);
      if (!target) throw new Error(`version ${version} of section ${key} not found`);
      this.sectionWrites++;
      for (const s of this.sections) if (s.section_key === key) s.is_current = s.version === version;
      this.assertOneCurrent(key);
      return { ...target };
    });
  }
  /** Mimics UPDATE ... WHERE status IN (...) RETURNING *: serialised, so only one caller can match. */
  transition(_id: string, from: string[], patch: Record<string, unknown>) {
    return this.serial(async () => {
      await Promise.resolve();
      if (!from.includes(this.proposal.status)) return null;
      this.patches.push(patch);
      Object.assign(this.proposal, patch);
      return { ...this.proposal };
    });
  }
  async updateProposal(_id: string, patch: Record<string, unknown>) {
    this.patches.push(patch);
    Object.assign(this.proposal, patch);
  }
  async logEvent(e: EventInput): Promise<string | null> { this.events.push(e); return null; }
}
