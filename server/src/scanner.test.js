import { describe, expect, it } from "vitest";
import { isScannerConfigured, scanBuffer, ScannerNotConfiguredError } from "./scanner.js";

describe("malware scanner boundary", () => {
  it("fails safe (not configured) when VIRUS_SCANNER_ENABLED is not true", async () => {
    expect(isScannerConfigured({})).toBe(false);
    await expect(scanBuffer(Buffer.from("clean"))).rejects.toBeInstanceOf(ScannerNotConfiguredError);
    await expect(scanBuffer(Buffer.from("clean"), { VIRUS_SCANNER_ENABLED: "false" })).rejects.toMatchObject({
      code: "SCANNER_NOT_CONFIGURED",
      httpStatus: 503,
    });
  });

  it("reports configured only when explicitly enabled", () => {
    expect(isScannerConfigured({ VIRUS_SCANNER_ENABLED: "true" })).toBe(true);
  });

  it("treats a missing scanner binary as unavailable (503), never clean", async () => {
    await expect(
      scanBuffer(Buffer.from("data"), {
        VIRUS_SCANNER_ENABLED: "true",
        VIRUS_SCANNER_BINARY: "traildeck-nonexistent-scanner-binary",
        VIRUS_SCANNER_ARGS: "",
      })
    ).rejects.toMatchObject({ code: "SCANNER_UNAVAILABLE", httpStatus: 503 });
  });
});
