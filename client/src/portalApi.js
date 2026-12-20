import { apiFetch } from "./api.js";

export function getPortalDashboard() {
  return apiFetch("/api/portal/dashboard");
}

export function listPortalDocuments() {
  return apiFetch("/api/portal/documents");
}

export function listPortalHearings() {
  return apiFetch("/api/portal/hearings");
}

export function listPortalCases() {
  return apiFetch("/api/portal/cases");
}

export function getPortalCase(caseId) {
  return apiFetch(`/api/portal/cases/${caseId}`);
}

export function listPortalRequests() {
  return apiFetch("/api/portal/requests");
}

export function getPortalRequest(requestId) {
  return apiFetch(`/api/portal/requests/${requestId}`);
}

export function createPortalUploadUrl(requestId, body) {
  return apiFetch(`/api/portal/requests/${requestId}/upload-url`, {
    method: "POST",
    body,
  });
}

export function submitPortalUpload(requestId, body) {
  return apiFetch(`/api/portal/requests/${requestId}/submit`, {
    method: "POST",
    body,
  });
}

export function getPortalDownloadUrl(caseId, documentId) {
  return apiFetch(`/api/portal/cases/${caseId}/documents/${documentId}/download`);
}
