// Intake validation. Pure functions, used on the server (and safe to reuse in the browser).

export type IntakeKey =
  | "client_name" | "client_email" | "company_name" | "date_of_call" | "salesperson_name"
  | "client_needs_summary" | "project_scope" | "goals_and_objectives"
  | "recommended_services" | "proposed_timeline" | "estimated_pricing";

export type IntakeField = {
  key: IntakeKey;
  label: string;
  required: boolean;
  kind: "text" | "email" | "date" | "textarea";
};

export const INTAKE_FIELDS: IntakeField[] = [
  { key: "client_name", label: "Client name", required: true, kind: "text" },
  { key: "client_email", label: "Client email", required: true, kind: "email" },
  { key: "company_name", label: "Company name", required: true, kind: "text" },
  { key: "date_of_call", label: "Date of call", required: true, kind: "date" },
  { key: "salesperson_name", label: "Salesperson name", required: true, kind: "text" },
  { key: "client_needs_summary", label: "Summary of the client's needs", required: true, kind: "textarea" },
  { key: "project_scope", label: "Project scope", required: true, kind: "textarea" },
  { key: "goals_and_objectives", label: "Goals and objectives", required: false, kind: "textarea" },
  { key: "recommended_services", label: "Recommended services or deliverables", required: false, kind: "textarea" },
  { key: "proposed_timeline", label: "Proposed timeline", required: false, kind: "textarea" },
  { key: "estimated_pricing", label: "Estimated pricing", required: false, kind: "textarea" },
];

export const MAX_SHORT = 200;
export const MAX_LONG = 10_000;

export type IntakeValues = Record<IntakeKey, string>;
export type IntakeResult = {
  ok: boolean;
  values: IntakeValues;
  errors: Partial<Record<IntakeKey, string>>;
  /** Labels of optional fields left blank (a notice, not an error). */
  missingOptional: string[];
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function validateIntake(input: Record<string, unknown>): IntakeResult {
  const values = {} as IntakeValues;
  const errors: IntakeResult["errors"] = {};
  const missingOptional: string[] = [];

  for (const f of INTAKE_FIELDS) {
    const raw = input[f.key];
    const v = typeof raw === "string" ? raw.trim() : "";
    values[f.key] = v;

    if (!v) {
      if (f.required) errors[f.key] = `${f.label} is required.`;
      else missingOptional.push(f.label);
      continue;
    }
    const max = f.kind === "textarea" ? MAX_LONG : MAX_SHORT;
    if (v.length > max) {
      errors[f.key] = `${f.label} must be ${max.toLocaleString("en-US")} characters or fewer.`;
    } else if (f.kind === "email" && !EMAIL_RE.test(v)) {
      errors[f.key] = "Enter a valid email address, for example name@company.com.";
    } else if (f.kind === "date" && !isValidDate(v)) {
      errors[f.key] = "Enter a valid date.";
    }
  }
  return { ok: Object.keys(errors).length === 0, values, errors, missingOptional };
}
