// The central log page: parsing the URL and building the query as a plain "plan".
// The plan is applied to the signed-in user's Supabase client, so row-level security decides access.

export const PAGE_SIZE = 50;
export const MAX_PAGE = 10_000;
export const LOG_STEPS = ["intake", "material", "generate", "regenerate", "edit", "submit", "approve", "reject", "document", "send", "log"] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LogFilters = {
  tab: "events" | "attempts";
  page: number;
  outcome: "all" | "failure";
  step: string | null;
  q: string;
  proposalId: string | null;
};

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Characters that would break a PostgREST filter or act as LIKE wildcards are removed from the search text. */
export function cleanSearch(raw: string | undefined): string {
  return (raw ?? "").replace(/[%_*,()"'\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Reads the URL query. Anything unexpected falls back to a safe default. */
export function parseLogParams(params: Params): LogFilters {
  const page = Number.parseInt(first(params.page) ?? "1", 10);
  const step = first(params.step) ?? "";
  const proposal = first(params.proposal) ?? "";
  return {
    tab: first(params.tab) === "attempts" ? "attempts" : "events",
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
    outcome: first(params.outcome) === "failure" ? "failure" : "all",
    step: (LOG_STEPS as readonly string[]).includes(step) ? step : null,
    q: cleanSearch(first(params.q)),
    proposalId: UUID_RE.test(proposal) ? proposal.toLowerCase() : null,
  };
}

export type LogPlan = {
  /** Column = value filters. */
  eq: [string, string][];
  /** proposal_id IN (...), from the client/company search. */
  inList: { column: string; values: string[] } | null;
  /** The search matched no proposal, so nothing can match: do not query. */
  empty: boolean;
  /** Inclusive row range. One extra row is requested to learn whether a next page exists. */
  from: number;
  to: number;
};

/**
 * `matchingProposalIds` is the result of searching proposals by client or company name (null when there is no search).
 * `withStep` is false for send_attempts, which has no step column.
 */
export function buildLogPlan(f: LogFilters, matchingProposalIds: string[] | null, withStep: boolean): LogPlan {
  const eq: [string, string][] = [];
  if (f.outcome === "failure") eq.push(["outcome", "failure"]);
  if (withStep && f.step) eq.push(["step", f.step]);
  if (f.proposalId) eq.push(["proposal_id", f.proposalId]);
  const searching = f.q.length > 0;
  const from = (f.page - 1) * PAGE_SIZE;
  return {
    eq,
    inList: searching && matchingProposalIds && matchingProposalIds.length > 0 ? { column: "proposal_id", values: matchingProposalIds } : null,
    empty: searching && (!matchingProposalIds || matchingProposalIds.length === 0),
    from,
    to: from + PAGE_SIZE, // PAGE_SIZE + 1 rows
  };
}

/** The or-filter for the proposal search (client or company name). */
export function searchFilter(q: string): string {
  return `client_name.ilike.%${q}%,company_name.ilike.%${q}%`;
}

type Chain<T> = {
  eq(column: string, value: string): T;
  in(column: string, values: string[]): T;
  order(column: string, opts: { ascending: boolean }): T;
  range(from: number, to: number): T;
};

/** Applies a plan to a Supabase query (or any chain with the same methods). Newest first. */
export function applyPlan<T extends Chain<T>>(query: T, plan: LogPlan): T {
  let q = query;
  for (const [c, v] of plan.eq) q = q.eq(c, v);
  if (plan.inList) q = q.in(plan.inList.column, plan.inList.values);
  return q.order("created_at", { ascending: false }).range(plan.from, plan.to);
}

/** Splits the fetched rows into the visible page and a "has next page" flag. */
export function splitPage<T>(rows: T[]): { rows: T[]; hasNext: boolean } {
  return { rows: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE };
}

/** Builds a /log URL from filters, overriding some values. Defaults are left out to keep URLs short. */
export function logHref(f: LogFilters, over: Partial<LogFilters> = {}): string {
  const x = { ...f, ...over };
  const sp = new URLSearchParams();
  if (x.tab === "attempts") sp.set("tab", "attempts");
  if (x.outcome === "failure") sp.set("outcome", "failure");
  if (x.step) sp.set("step", x.step);
  if (x.q) sp.set("q", x.q);
  if (x.proposalId) sp.set("proposal", x.proposalId);
  if (x.page > 1) sp.set("page", String(x.page));
  const s = sp.toString();
  return s ? `/log?${s}` : "/log";
}

/** "2027-01-02 10:00:05 UTC" */
export function utcSeconds(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : `${d.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}
