import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, MAX_SUBMIT_BYTES, sanitizeFilename, selectedFiles, SUBMIT_TOTAL_MESSAGE, validateFile, validateFileCount, validateSubmitTotal } from "./files";

describe("validateFile", () => {
  it("accepts txt, md and pdf (any case)", () => {
    expect(validateFile({ name: "notes.txt", size: 10 })).toBeNull();
    expect(validateFile({ name: "notes.MD", size: 10 })).toBeNull();
    expect(validateFile({ name: "call.pdf", size: 10 })).toBeNull();
  });
  it("rejects other extensions, including a double extension", () => {
    expect(validateFile({ name: "run.exe", size: 10 })).toMatch(/not allowed/);
    expect(validateFile({ name: "notes.txt.exe", size: 10 })).toMatch(/not allowed/);
    expect(validateFile({ name: "noextension", size: 10 })).toMatch(/not allowed/);
  });
  it("rejects an empty file", () => {
    expect(validateFile({ name: "a.txt", size: 0 })).toMatch(/empty/);
  });
  it("the limit is 4 MB (Vercel allows about 4.5 MB per request), and the message says so", () => {
    expect(MAX_FILE_BYTES).toBe(4 * 1024 * 1024);
    expect(validateFile({ name: "a.pdf", size: 5 * 1024 * 1024 })).toMatch(/limit is 4 MB per file/);
    expect(validateFile({ name: "a.txt", size: 4 * 1024 * 1024 + 1 })).toMatch(/too large \(4\.0 MB\)/);
  });

  it("accepts exactly 4 MB and rejects one byte more", () => {
    expect(validateFile({ name: "a.pdf", size: MAX_FILE_BYTES })).toBeNull();
    expect(validateFile({ name: "a.pdf", size: MAX_FILE_BYTES + 1 })).toMatch(/too large/);
  });
});

describe("validateSubmitTotal (combined limit for one submit)", () => {
  const MB = 1024 * 1024;
  it("allows files that add up to exactly 4 MB, and one file up to 4 MB", () => {
    expect(MAX_SUBMIT_BYTES).toBe(4 * MB);
    expect(validateSubmitTotal([{ size: 2 * MB }, { size: 2 * MB }])).toBeNull();
    expect(validateSubmitTotal([{ size: 4 * MB }])).toBeNull();
    expect(validateSubmitTotal([])).toBeNull();
  });
  it("refuses more than 4 MB in total even when every file is under the per-file limit", () => {
    const files = [{ size: 2 * MB }, { size: 2 * MB + 1 }];
    expect(files.every((f) => validateFile({ name: "a.txt", size: f.size }) === null)).toBe(true);
    expect(validateSubmitTotal(files)).toBe("Uploads are limited to about 4 MB per submit. Add large files one at a time.");
    expect(validateSubmitTotal([{ size: 1.5 * MB }, { size: 1.5 * MB }, { size: 1.5 * MB }])).toBe(SUBMIT_TOTAL_MESSAGE);
  });
  it("the 3-files-per-proposal limit is separate and unchanged", () => {
    expect(validateFileCount(0, 3)).toBeNull();
    expect(validateFileCount(3, 1)).toMatch(/at most 3/);
  });
});

describe("validateFileCount", () => {
  it("allows up to 3 files in total", () => {
    expect(validateFileCount(0, 3)).toBeNull();
    expect(validateFileCount(2, 1)).toBeNull();
  });
  it("rejects a fourth file", () => {
    expect(validateFileCount(3, 1)).toMatch(/at most 3/);
    expect(validateFileCount(1, 3)).toMatch(/at most 3/);
  });
});

describe("sanitizeFilename", () => {
  it("removes path parts and unsafe characters", () => {
    expect(sanitizeFilename("../../etc/pass wd.txt")).toBe("pass_wd.txt");
    expect(sanitizeFilename("C:\\x\\call notes (1).pdf")).toBe("call_notes_1_.pdf");
  });
  it("never returns an empty name", () => {
    expect(sanitizeFilename("...")).toBe("file");
  });
});

describe("selectedFiles", () => {
  it("ignores the empty entry a browser sends when no file is chosen", () => {
    expect(selectedFiles([new File([], "")])).toEqual([]);
    expect(selectedFiles([new File([], "undefined")])).toEqual([]);
  });
  it("ignores non-file entries", () => {
    expect(selectedFiles(["text", null, undefined])).toEqual([]);
  });
  it("keeps real files, and keeps a real but empty file so it is rejected by name", () => {
    const real = new File(["hello"], "notes.txt");
    const emptyReal = new File([], "empty.txt");
    const kept = selectedFiles([new File([], ""), real, emptyReal]);
    expect(kept.map((f) => f.name)).toEqual(["notes.txt", "empty.txt"]);
    expect(validateFile(emptyReal)).toMatch(/"empty\.txt" is empty/);
  });
  it("uses the real file name in rejection messages", () => {
    expect(validateFile(new File(["x"], "report.docx"))).toMatch(/"report\.docx" is not allowed/);
  });
});
