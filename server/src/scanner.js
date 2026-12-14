import { spawn } from "node:child_process";

// Malware-scanning boundary for quarantined client uploads (Phase 7).
//
// The scanner is an external command (ClamAV `clamscan` by default) fed the
// file bytes on stdin. It is enabled ONLY when VIRUS_SCANNER_ENABLED=true.
// When unconfigured, scanBuffer throws ScannerNotConfiguredError and the
// upload pipeline fails safe with a 503 — files are NEVER treated as clean
// by default. To enable: install a scanner, set VIRUS_SCANNER_ENABLED=true
// and optionally VIRUS_SCANNER_BINARY / VIRUS_SCANNER_ARGS (e.g.
// "clamscan --stdin --no-summary"). No paid service is assumed.

export class ScannerNotConfiguredError extends Error {
  constructor() {
    super("Malware scanning is not configured on the server.");
    this.name = "ScannerNotConfiguredError";
    this.code = "SCANNER_NOT_CONFIGURED";
    this.httpStatus = 503;
  }
}

export class ScannerUnavailableError extends Error {
  constructor() {
    super("Malware scanning is unavailable right now.");
    this.name = "ScannerUnavailableError";
    this.code = "SCANNER_UNAVAILABLE";
    this.httpStatus = 503;
  }
}

const SCAN_TIMEOUT_MS = 30_000;

function scannerConfig(env = process.env) {
  if (env.VIRUS_SCANNER_ENABLED !== "true") return null;
  return {
    binary: env.VIRUS_SCANNER_BINARY || "clamscan",
    args: (env.VIRUS_SCANNER_ARGS || "--stdin --no-summary").split(/\s+/).filter(Boolean),
  };
}

export function isScannerConfigured(env = process.env) {
  return Boolean(scannerConfig(env));
}

// Returns { infected: boolean }. Throws ScannerNotConfiguredError when no
// scanner is configured, ScannerUnavailableError on scanner failure —
// callers must treat both as "do not accept the file".
export function scanBuffer(buffer, env = process.env) {
  const config = scannerConfig(env);
  if (!config) {
    return Promise.reject(new ScannerNotConfiguredError());
  }
  return new Promise((resolve, reject) => {
    const child = spawn(config.binary, config.args, { stdio: ["pipe", "pipe", "pipe"] });
    let output = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new ScannerUnavailableError());
    }, SCAN_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      if (output.length > 8192) output = output.slice(-8192);
    });
    child.stderr.on("data", () => {});
    child.on("error", () => {
      clearTimeout(timer);
      reject(new ScannerUnavailableError());
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve({ infected: false });
      if (code === 1 && /FOUND/.test(output)) return resolve({ infected: true });
      return reject(new ScannerUnavailableError());
    });
    child.stdin.on("error", () => {});
    child.stdin.end(buffer);
  });
}
