import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, sanitizeFilename, selectedFiles, validateFile, validateFileCount } from "./files";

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
  it("accepts exactly 5 MB and rejects one byte more", () => {
    expect(validateFile({ name: "a.pdf", size: MAX_FILE_BYTES })).toBeNull();
    expect(validateFile({ name: "a.pdf", size: MAX_FILE_BYTES + 1 })).toMatch(/too large/);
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
