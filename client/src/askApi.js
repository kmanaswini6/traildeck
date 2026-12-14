import { apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function askCase(caseId, question) {
  return apiFetch(`/api/cases/${caseId}/ask`, {
    method: "POST",
    body: { question },
  });
}

export function getAskHistory(caseId) {
  return apiFetch(withQuery(`/api/cases/${caseId}/ask/history`));
}
