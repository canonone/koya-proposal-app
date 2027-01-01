// Supporting-material validation. Pure functions; the server runs them on every upload.

export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_FILES_PER_PROPOSAL = 3;
export const MAX_PASTED_CHARS = 100_000;
export const ALLOWED_EXTENSIONS = [".txt", ".md", ".pdf"] as const;

export function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

/** Returns an error message, or null when the file is acceptable. */
export function validateFile(file: { name: string; size: number }): string | null {
  const name = file.name || "(unnamed)";
  if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name) as (typeof ALLOWED_EXTENSIONS)[number])) {
    return `"${name}" is not allowed. Only .txt, .md and .pdf files are accepted.`;
  }
  if (file.size === 0) return `"${name}" is empty.`;
  if (file.size > MAX_FILE_BYTES) {
    return `"${name}" is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). The limit is 5 MB per file.`;
  }
  return null;
}

/** Returns an error message when adding `incoming` files would pass the per-proposal limit. */
export function validateFileCount(existing: number, incoming: number): string | null {
  if (existing + incoming > MAX_FILES_PER_PROPOSAL) {
    return `A proposal can have at most ${MAX_FILES_PER_PROPOSAL} files. It has ${existing}, and you tried to add ${incoming}.`;
  }
  return null;
}

/** Safe storage file name: no path parts, only letters, digits, dot, dash, underscore. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-100);
  return cleaned || "file";
}

/**
 * The files the user actually chose. A form with no file chosen still submits one empty entry
 * (size 0, and a name that is empty or the literal string "undefined"): ignore it. A real file
 * that happens to be empty keeps its real name and is still rejected by validateFile.
 */
export function selectedFiles(entries: unknown[]): File[] {
  return entries.filter(
    (e): e is File =>
      e instanceof File && !(e.size === 0 && (e.name === "" || e.name === "undefined")),
  );
}
