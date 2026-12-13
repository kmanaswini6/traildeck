// File-signature checks used before a document is registered. The extension
// and MIME allowlist stops casual mismatches; these signatures stop a file
// whose bytes contradict its declared type (for example HTML renamed to .pdf).

const SIGNATURES = {
  "application/pdf": [[0x25, 0x50, 0x44, 0x46, 0x2d]], // %PDF-
  "application/x-pdf": [[0x25, 0x50, 0x44, 0x46, 0x2d]],
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  "application/msword": [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]], // OLE2
  // DOCX is an OOXML ZIP archive; accept the common ZIP local/empty/spanned
  // headers. Full archive validation is intentionally out of scope here.
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
    [0x50, 0x4b, 0x03, 0x04],
    [0x50, 0x4b, 0x05, 0x06],
    [0x50, 0x4b, 0x07, 0x08],
  ],
};

function startsWith(bytes, signature) {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function isProbablyText(bytes) {
  if (bytes.length === 0) return false;
  let controlBytes = 0;
  for (const byte of bytes) {
    if (byte === 0x00) return false;
    const isAllowedControl = byte === 0x09 || byte === 0x0a || byte === 0x0d;
    const isControl = byte < 0x20 && !isAllowedControl;
    if (isControl) controlBytes += 1;
  }
  // A small number of control characters can occur in real text; binary files
  // contain many more. UTF-8 multibyte bytes are >= 0x80 and are ignored.
  return controlBytes / bytes.length < 0.05;
}

/**
 * @param {string} mimeType declared MIME type from the approved metadata
 * @param {Buffer|Uint8Array} bytes first bytes of the stored object
 * @returns {boolean} true when the bytes are consistent with the declared type
 */
export function validateFileSignature(mimeType, bytes) {
  if (!bytes || bytes.length === 0) return false;
  if (mimeType === "text/plain") return isProbablyText(bytes);
  const signatures = SIGNATURES[mimeType];
  if (!signatures) return false;
  return signatures.some((signature) => startsWith(bytes, signature));
}

export const SIGNATURE_CHECKED_MIME_TYPES = Object.freeze([
  ...Object.keys(SIGNATURES),
  "text/plain",
]);
