import { ApiError, apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function createDocumentUploadUrl(caseId, body) {
  return apiFetch(`/api/cases/${caseId}/documents/upload-url`, {
    method: "POST",
    body,
  });
}

export function completeDocumentUpload(caseId, uploadToken) {
  return apiFetch(`/api/cases/${caseId}/documents/complete`, {
    method: "POST",
    body: { uploadToken },
  });
}

export function listDocuments(caseId) {
  return apiFetch(`/api/cases/${caseId}/documents`);
}

export function getDocumentDownloadUrl(caseId, documentId) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}/download`);
}

export function deleteDocument(caseId, documentId) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}`, {
    method: "DELETE",
  });
}

export function getDocumentIntelligence(caseId, documentId) {
  return apiFetch(
    `/api/cases/${caseId}/documents/${documentId}/intelligence`
  );
}

export function processDocument(caseId, documentId) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}/process`, {
    method: "POST",
  });
}

export function retryDocumentProcessing(caseId, documentId) {
  return apiFetch(
    `/api/cases/${caseId}/documents/${documentId}/intelligence/retry`,
    { method: "POST" }
  );
}

export function getStructuredExtraction(caseId, documentId) {
  return apiFetch(
    `/api/cases/${caseId}/documents/${documentId}/structured-extraction`
  );
}

export function searchDocuments(params = {}) {
  return apiFetch(withQuery("/api/documents/search", params));
}

export function semanticSearchDocuments(params = {}) {
  return apiFetch(withQuery("/api/documents/semantic-search", params));
}

export function updateDocumentSharing(caseId, documentId, sharedWithClient) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}/sharing`, {
    method: "PATCH",
    body: { sharedWithClient },
  });
}

export function indexDocument(caseId, documentId) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}/index`, {
    method: "POST",
  });
}

// The browser transfers bytes directly to short-lived presigned storage URLs.
// No storage credentials are involved. XHR is used only for uploads because it
// exposes actual request-byte progress, which fetch does not currently provide.
export function uploadFileToStorage(uploadUrl, file, mimeType, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", uploadUrl);
    request.setRequestHeader("Content-Type", mimeType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress?.({ loaded: event.loaded, total: event.total });
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
        return;
      }
      reject(new ApiError({
        status: request.status,
        code: "STORAGE_UPLOAD_FAILED",
        message: "Storage rejected the upload. Please try again.",
      }));
    };
    request.onerror = () => {
      reject(new ApiError({
        status: 0,
        code: "NETWORK_ERROR",
        message: "Could not reach document storage. Check your connection and retry.",
      }));
    };
    request.onabort = () => {
      reject(new ApiError({
        status: 0,
        code: "UPLOAD_CANCELLED",
        message: "The upload was cancelled before it completed.",
      }));
    };
    request.send(file);
  });
}

export async function downloadStoredFile(downloadUrl, { onProgress } = {}) {
  let response;
  try {
    response = await fetch(downloadUrl);
  } catch {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Could not reach document storage. Check your connection and retry.",
    });
  }
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: "STORAGE_DOWNLOAD_FAILED",
      message: "Storage rejected the download. Please try again.",
    });
  }

  const declaredSize = Number(response.headers.get("Content-Length"));
  const total = Number.isFinite(declaredSize) && declaredSize > 0 ? declaredSize : 0;
  if (!response.body?.getReader) {
    const blob = await response.blob();
    onProgress?.({ loaded: blob.size, total: total || blob.size });
    return blob;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.({ loaded, total });
  }
  return new Blob(chunks, {
    type: response.headers.get("Content-Type") || "application/octet-stream",
  });
}
