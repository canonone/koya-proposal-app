"use client";

import { useActionState } from "react";
import { createProposal, type CreateState } from "./actions";
import { INTAKE_FIELDS } from "@/lib/validation/intake";

const inputCls = "mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-gray-900";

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

export function IntakeForm({
  defaultSalesperson, formAction = createProposal, initialValues, submitLabel = "Save proposal", hidden, withMaterials = true,
}: Props) {
  const [state, action, pending] = useActionState<CreateState, FormData>(formAction, { values: initialValues });
  const v = state.values ?? {};
  const errs = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5">
      {Object.entries(hidden ?? {}).map(([k, val]) => <input key={k} type="hidden" name={k} value={val} />)}
      {state.error && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <strong>Failed at step &ldquo;{state.error.step}&rdquo;:</strong> {state.error.message}
        </div>
      )}
      {Object.keys(errs).length > 0 && (
        <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Please fix the highlighted fields below.
        </div>
      )}
      {state.missingOptional && state.missingOptional.length > 0 && (
        <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Missing: {state.missingOptional.join(", ")}. Claude will mark these as [TO CONFIRM].
        </div>
      )}

      {INTAKE_FIELDS.map((f) => {
        const value = v[f.key] ?? (f.key === "salesperson_name" ? defaultSalesperson : "");
        const err = errs[f.key];
        return (
          <label key={f.key} className="block text-sm font-medium text-gray-800">
            {f.label} {f.required ? <span className="text-red-600">*</span> : <span className="font-normal text-gray-500">(optional)</span>}
            {f.kind === "textarea" ? (
              <textarea name={f.key} rows={4} defaultValue={value} aria-invalid={!!err} className={inputCls} />
            ) : (
              <input name={f.key} type={f.kind === "text" ? "text" : f.kind} defaultValue={value}
                aria-invalid={!!err} className={inputCls} />
            )}
            {err && <span className="mt-1 block text-sm font-normal text-red-700">{err}</span>}
          </label>
        );
      })}

      {withMaterials && (
      <fieldset className="space-y-3 rounded border border-gray-200 bg-white p-4">
        <legend className="px-1 text-sm font-semibold text-gray-900">Supporting material (optional)</legend>
        <label className="block text-sm font-medium text-gray-800">
          Paste notes or text
          <textarea name="pasted_text" rows={5} defaultValue={state.pasted ?? ""} className={inputCls} />
        </label>
        <label className="block text-sm font-medium text-gray-800">
          Upload files (.txt, .md, .pdf; up to 3 files, 4 MB each, about 4 MB per submit in total)
          <input name="files" type="file" multiple accept=".txt,.md,.pdf"
            className="mt-1 block w-full text-sm text-gray-900" />
        </label>
        {state.error && <p className="text-xs text-gray-600">If saving failed, choose your files again.</p>}
      </fieldset>
      )}

      <button type="submit" disabled={pending}
        className="rounded bg-gray-900 px-4 py-2 text-white disabled:opacity-60">
        {pending ? "Saving..." : submitLabel}
      </button>
    </form>
  );
}
