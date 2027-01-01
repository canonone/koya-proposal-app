import type { ReactNode } from "react";

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** Pretty-printed, lightly coloured JSON. Read-only; long lines wrap, so it stays readable on a phone. */
export function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value ?? null, null, 2) ?? "null";
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) parts.push(text.slice(last, i));
    const cls = m[1] ? (m[2] ? "text-sky-300" : "text-emerald-300") : m[3] ? "text-violet-300" : "text-amber-300";
    parts.push(<span key={i} className={cls}>{m[1] ? m[1] : m[0]}</span>);
    if (m[2]) parts.push(m[2]);
    last = i + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-control bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">{parts}</pre>
  );
}
