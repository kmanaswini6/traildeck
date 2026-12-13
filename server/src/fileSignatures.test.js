import { describe, expect, it } from "vitest";
import { validateFileSignature } from "./fileSignatures.js";

const ascii = (text) => Buffer.from(text, "utf-8");

describe("file signature validation", () => {
  it("accepts a real PDF header and rejects HTML renamed to PDF", () => {
    expect(validateFileSignature("application/pdf", ascii("%PDF-1.7\n..."))).toBe(true);
    expect(validateFileSignature("application/pdf", ascii("<html>not a pdf</html>"))).toBe(false);
  });

  it("accepts PNG and JPEG headers and rejects mismatches", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(validateFileSignature("image/png", png)).toBe(true);
    expect(validateFileSignature("image/png", ascii("%PDF-1.7"))).toBe(false);
    expect(validateFileSignature("image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(validateFileSignature("image/jpeg", png)).toBe(false);
  });

  it("accepts OLE2 DOC and ZIP-based DOCX headers", () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
    expect(validateFileSignature("application/msword", ole)).toBe(true);
    expect(validateFileSignature("application/msword", ascii("plain text"))).toBe(false);

    const docx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(
      validateFileSignature(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        docx
      )
    ).toBe(true);
    expect(
      validateFileSignature(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ascii("not a zip")
      )
    ).toBe(false);
  });

  it("accepts text and rejects NUL bytes or binary control data", () => {
    expect(validateFileSignature("text/plain", ascii("Plain legal text.\nSecond line.\n"))).toBe(true);
    expect(validateFileSignature("text/plain", Buffer.from("text\0binary", "utf-8"))).toBe(false);
    expect(
      validateFileSignature("text/plain", Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]))
    ).toBe(false);
  });

  it("rejects empty input and unknown declared types", () => {
    expect(validateFileSignature("application/pdf", Buffer.alloc(0))).toBe(false);
    expect(validateFileSignature("application/x-msdownload", ascii("MZ"))).toBe(false);
    expect(validateFileSignature("text/plain", Buffer.alloc(0))).toBe(false);
  });
});
