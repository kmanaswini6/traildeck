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

export function patchCase(id, body) {
  return apiFetch(`/api/cases/${id}`, { method: "PATCH", body });
}

export function deleteCase(id) {
  return apiFetch(`/api/cases/${id}`, { method: "DELETE" });
}
