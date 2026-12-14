import { apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function listCases(params = {}) {
  return apiFetch(withQuery("/api/cases", params));
}

export function createCase(body) {
  return apiFetch("/api/cases", { method: "POST", body });
}

export function getCase(id) {
  return apiFetch(`/api/cases/${id}`);
}

export function getCaseIntelligence(id) {
  return apiFetch(`/api/cases/${id}/intelligence`);
}

export function getCaseTimeline(id) {
  return apiFetch(`/api/cases/${id}/timeline`);
}

export function getCaseReport(id) {
  return apiFetch(`/api/cases/${id}/report`);
}

export function getMissingDocuments(id) {
  return apiFetch(`/api/cases/${id}/missing-documents`);
}

export function dismissMissingDocument(id, category) {
  return apiFetch(`/api/cases/${id}/missing-documents/${category}/dismiss`, {
    method: "POST",
  });
}

export function listDocumentRequests(caseId, params = {}) {
  return apiFetch(withQuery(`/api/cases/${caseId}/requests`, params));
}

export function createDocumentRequest(caseId, body) {
  return apiFetch(`/api/cases/${caseId}/requests`, { method: "POST", body });
}

export function updateDocumentRequest(caseId, requestId, body) {
  return apiFetch(`/api/cases/${caseId}/requests/${requestId}`, { method: "PATCH", body });
}

export function cancelDocumentRequest(caseId, requestId) {
  return apiFetch(`/api/cases/${caseId}/requests/${requestId}/cancel`, { method: "POST", body: {} });
}

export function acceptDocumentRequest(caseId, requestId) {
  return apiFetch(`/api/cases/${caseId}/requests/${requestId}/accept`, { method: "POST", body: {} });
}

export function rejectDocumentRequest(caseId, requestId, reason) {
  return apiFetch(`/api/cases/${caseId}/requests/${requestId}/reject`, {
    method: "POST",
    body: { reason },
  });
}

export function requestReplacement(caseId, requestId) {
  return apiFetch(`/api/cases/${caseId}/requests/${requestId}/request-replacement`, {
    method: "POST",
    body: {},
  });
}

export function getRequestSubmissionDownloadUrl(caseId, requestId, submissionId) {
  return apiFetch(
    `/api/cases/${caseId}/requests/${requestId}/submissions/${submissionId}/download`
  );
}

export function undismissMissingDocument(id, category) {
  return apiFetch(`/api/cases/${id}/missing-documents/${category}/dismiss`, {
    method: "DELETE",
  });
}

export function patchCase(id, body) {
  return apiFetch(`/api/cases/${id}`, { method: "PATCH", body });
}

export function deleteCase(id) {
  return apiFetch(`/api/cases/${id}`, { method: "DELETE" });
}
