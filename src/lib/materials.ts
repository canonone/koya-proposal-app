import "server-only";
import { randomUUID } from "node:crypto";
import { extractText } from "unpdf";
import { createAdminClient } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/events";
import {
  MAX_PASTED_CHARS, fileExtension, sanitizeFilename, selectedFiles, validateFile, validateFileCount,
} from "@/lib/validation/files";

const BUCKET = "proposal-materials";
const MIN_PDF_TEXT_CHARS = 20;

/** Reads a file's text. Throws an Error with a user-facing message when it cannot be read. */
export async function extractFileText(name: string, bytes: Uint8Array): Promise<string> {
  const ext = fileExtension(name);
  let text: string;

  if (ext === ".pdf") {
    try {
      const res = await extractText(new Uint8Array(bytes), { mergePages: true });
      text = Array.isArray(res.text) ? res.text.join("\n") : res.text;
    } catch {
      throw new Error(`"${name}" could not be read. The PDF may be corrupt or password-protected.`);
    }
    if (text.replace(/\s+/g, "").length < MIN_PDF_TEXT_CHARS) {
      throw new Error(`"${name}" has no readable text. It looks like a scanned PDF, which is not supported. Paste the text instead.`);
    }
  } else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
    } catch {
      throw new Error(`"${name}" is not valid UTF-8 text.`);
    }
    if (text.includes("\u0000")) throw new Error(`"${name}" looks like a binary file, not text.`);
    if (!text.trim()) throw new Error(`"${name}" contains no text.`);
  }
  return text.trim();
}

export type MaterialResult = { errors: string[]; added: number };

/**
 * Saves pasted text and/or files as materials for a proposal. Every item writes a 'material'
 * event. Failures are collected, never thrown, and nothing is silently skipped.
 */
export async function addMaterials(args: {
  proposalId: string;
  actorId: string;
  pasted: string;
  files: File[];
}): Promise<MaterialResult> {
  const admin = createAdminClient();
  const errors: string[] = [];
  let added = 0;

  const fail = async (label: string, message: string) => {
    errors.push(message);
    const logErr = await logEvent({
      proposalId: args.proposalId, actorId: args.actorId, step: "material",
      outcome: "failure", message, details: { material: label },
    });
    if (logErr) errors.push(logErr);
  };
  const ok = async (label: string, message: string, details: Record<string, unknown>) => {
    const logErr = await logEvent({
      proposalId: args.proposalId, actorId: args.actorId, step: "material",
      outcome: "success", message, details: { material: label, ...details },
    });
    if (logErr) errors.push(logErr);
  };

  // Pasted text
  const pasted = args.pasted.trim();
  if (pasted) {
    if (pasted.length > MAX_PASTED_CHARS) {
      await fail("pasted text", `Pasted text is too long (${pasted.length.toLocaleString("en-US")} characters). The limit is ${MAX_PASTED_CHARS.toLocaleString("en-US")}.`);
    } else {
      const { error } = await admin.from("proposal_materials").insert({
        proposal_id: args.proposalId, filename: null, mime_type: "text/plain",
        size_bytes: new TextEncoder().encode(pasted).length, storage_path: null, extracted_text: pasted,
      });
      if (error) await fail("pasted text", `Could not save the pasted text: ${error.message}`);
      else { added++; await ok("pasted text", "Pasted text added", { chars: pasted.length }); }
    }
  }

  // Files
  const files = selectedFiles(args.files);
  if (files.length) {
    const { count, error: countErr } = await admin
      .from("proposal_materials").select("id", { count: "exact", head: true })
      .eq("proposal_id", args.proposalId).not("storage_path", "is", null);
    if (countErr) {
      await fail("files", `Could not check the existing files: ${countErr.message}`);
      return { errors, added };
    }
    let existing = count ?? 0;

    for (const file of files) {
      const invalid = validateFile(file);
      if (invalid) { await fail(file.name, invalid); continue; }
      const countMsg = validateFileCount(existing, 1);
      if (countMsg) { await fail(file.name, countMsg); continue; }

      let storagePath: string | null = null;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const text = await extractFileText(file.name, bytes);
        storagePath = `${args.proposalId}/${randomUUID()}-${sanitizeFilename(file.name)}`;
        const up = await admin.storage.from(BUCKET).upload(storagePath, bytes, {
          contentType: file.type || "application/octet-stream", upsert: false,
        });
        if (up.error) throw new Error(`Could not store "${file.name}": ${up.error.message}`);
        const ins = await admin.from("proposal_materials").insert({
          proposal_id: args.proposalId, filename: file.name, mime_type: file.type || null,
          size_bytes: file.size, storage_path: storagePath, extracted_text: text,
        });
        if (ins.error) throw new Error(`Could not save "${file.name}": ${ins.error.message}`);
        existing++; added++;
        await ok(file.name, `File "${file.name}" added`, { size_bytes: file.size, chars: text.length });
      } catch (err) {
        if (storagePath) await admin.storage.from(BUCKET).remove([storagePath]).catch(() => {});
        await fail(file.name, err instanceof Error ? err.message : String(err));
      }
    }
  }
  return { errors, added };
}
