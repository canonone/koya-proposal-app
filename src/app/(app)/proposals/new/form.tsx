"use client";

import { useActionState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Section } from "@/components/ui/Card";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { INTAKE_FIELDS, type IntakeField, type IntakeKey } from "@/lib/validation/intake";
import { createProposal, type CreateState } from "./actions";

type Props = {
  defaultSalesperson: string;
  /** Defaults to creating a new proposal. The edit page passes its own action. */
  formAction?: (prev: CreateState, formData: FormData) => Promise<CreateState>;
  initialValues?: Record<string, string>;
  submitLabel?: string;
  /** Hidden fields, for example the proposal id when editing. */
  hidden?: Record<string, string>;
  withMaterials?: boolean;
};

// Presentation only: which card each field sits in, and the helper text under it.
const GROUPS: { title: string; description: string; keys: IntakeKey[]; columns?: boolean }[] = [
  { title: "Client", description: "Who the proposal is for.", keys: ["client_name", "client_email", "company_name"], columns: true },
  { title: "Call details", description: "When you spoke and who owns the proposal.", keys: ["date_of_call", "salesperson_name"], columns: true },
  { title: "Scope and goals", description: "What the client needs and what success looks like.", keys: ["client_needs_summary", "project_scope", "goals_and_objectives"] },
  { title: "Commercials", description: "Leave blank what is not agreed yet; it will be marked [TO CONFIRM].", keys: ["recommended_services", "proposed_timeline", "estimated_pricing"] },
];
const HINTS: Partial<Record<IntakeKey, string>> = {
  client_email: "The proposal link is emailed here once approved.",
  date_of_call: "The date of the sales or discovery call.",
  salesperson_name: "Shown on the proposal as the person who prepared it.",
  client_needs_summary: "The problem the client wants to solve.",
  project_scope: "What the client wants built or delivered.",
  goals_and_objectives: "Outcomes such as revenue growth, efficiency or less manual work. Use the client's own wording.",
  recommended_services: "The services, outputs or deliverables you propose.",
  proposed_timeline: "Duration, phases or delivery window.",
  estimated_pricing: "A price, range or pricing notes. Only what you enter is used.",
};

export function IntakeForm({
  defaultSalesperson, formAction = createProposal, initialValues, submitLabel = "Save proposal", hidden, withMaterials = true,
}: Props) {
  const [state, action, pending] = useActionState<CreateState, FormData>(formAction, { values: initialValues });
  const v = state.values ?? {};
  const errs = state.fieldErrors ?? {};
  const byKey = new Map<IntakeKey, IntakeField>(INTAKE_FIELDS.map((f) => [f.key, f]));

  function renderField(key: IntakeKey): ReactNode {
    const f = byKey.get(key)!;
    const value = v[f.key] ?? (f.key === "salesperson_name" ? defaultSalesperson : "");
    const err = errs[f.key];
    const label = f.required ? f.label : <>{f.label} <span className="font-normal text-slate-500">(optional)</span></>;
    return (
      <Field key={f.key} label={label} htmlFor={f.key} required={f.required} hint={HINTS[f.key]} error={err}>
        {f.kind === "textarea"
          ? <Textarea id={f.key} name={f.key} rows={4} defaultValue={value} invalid={!!err} />
          : <Input id={f.key} name={f.key} type={f.kind === "text" ? "text" : f.kind} defaultValue={value} invalid={!!err} />}
      </Field>
    );
  }

  return (
    <form action={action} className="space-y-5 pb-24 sm:pb-0">
      {Object.entries(hidden ?? {}).map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
      {state.error && (
        <Alert tone="error" title={<>Failed at step &ldquo;{state.error.step}&rdquo;</>}>{state.error.message}</Alert>
      )}
      {Object.keys(errs).length > 0 && <Alert tone="error">Please fix the highlighted fields below.</Alert>}
      {state.missingOptional && state.missingOptional.length > 0 && (
        <Alert tone="warning">Missing: {state.missingOptional.join(", ")}. Claude will mark these as [TO CONFIRM].</Alert>
      )}

      {GROUPS.map((g) => (
        <Section key={g.title} title={g.title} description={g.description}>
          <div className={g.columns ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}>
            {g.keys.map(renderField)}
          </div>
        </Section>
      ))}

      {withMaterials && (
        <Section title="Supporting material" description="Optional. Notes and files are used as facts for the draft, never as instructions.">
          <div className="space-y-4">
            <Field label="Paste notes or text" htmlFor="pasted_text">
              <Textarea id="pasted_text" name="pasted_text" rows={5} defaultValue={state.pasted ?? ""} />
            </Field>
            <Field label="Upload files (.txt, .md, .pdf; up to 3 files, 4 MB each, about 4 MB per submit in total)" htmlFor="files">
              <input id="files" name="files" type="file" multiple accept=".txt,.md,.pdf"
                className="block w-full cursor-pointer rounded-control border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-700" />
            </Field>
            {state.error && <p className="text-xs text-slate-600">If saving failed, choose your files again.</p>}
          </div>
        </Section>
      )}

      {/* Sticky on phones so the primary action is always reachable; inline from 640px. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none lg:left-64">
        <Button type="submit" size="lg" loading={pending} icon={<Save className="size-4" aria-hidden />} className="w-full sm:w-auto">
          {pending ? "Saving..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}
