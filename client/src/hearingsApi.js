import { apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function listHearings(caseId, params = {}) {
  return apiFetch(withQuery(`/api/cases/${caseId}/hearings`, params));
}

export function createHearing(caseId, body) {
  return apiFetch(`/api/cases/${caseId}/hearings`, { method: "POST", body });
}

export function updateHearing(caseId, hearingId, body) {
  return apiFetch(`/api/cases/${caseId}/hearings/${hearingId}`, {
    method: "PATCH",
    body,
  });
}

export function deleteHearing(caseId, hearingId) {
  return apiFetch(`/api/cases/${caseId}/hearings/${hearingId}`, { method: "DELETE" });
}
