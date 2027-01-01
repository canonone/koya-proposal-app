// Search box and status chips on the proposals list (read from the URL, applied to the Supabase query).

export const LIST_STATUSES = ["draft", "pending_approval", "changes_requested", "approved", "sending", "sent", "send_failed"] as const;

export type ListFilters = { q: string; status: string | null };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Characters that would break a PostgREST `or(...)` filter or act as wildcards are removed; the length is capped. */
export const cleanSearch = (raw: string): string => raw.replace(/[,()%*\\_"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

export function parseListParams(sp: Record<string, string | string[] | undefined>): ListFilters {
  const status = one(sp.status);
  return {
    q: cleanSearch(one(sp.q) ?? ""),
    status: status && (LIST_STATUSES as readonly string[]).includes(status) ? status : null,
  };
}

export const listSearchFilter = (q: string) => `client_name.ilike.%${q}%,company_name.ilike.%${q}%`;

/** Link for a chip or the form, keeping the other filter. */
export function listHref(f: ListFilters, patch: Partial<ListFilters>): string {
  const n = { ...f, ...patch };
  const p = new URLSearchParams();
  if (n.q) p.set("q", n.q);
  if (n.status) p.set("status", n.status);
  const s = p.toString();
  return s ? `/proposals?${s}` : "/proposals";
}
