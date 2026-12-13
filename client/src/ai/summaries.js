import { apiFetch } from "../api.js";

// AI summaries are generated and persisted server-side. When GEMINI_API_KEY is
// not configured the server returns 503 NOT_CONFIGURED; nothing is fabricated
// on the client.
export function startSummaryProcessing(caseId, documentId) {
  return apiFetch(
    `/api/cases/${caseId}/documents/${documentId}/summaries`,
    { method: "POST" }
  );
}

export function getSummary(caseId, documentId) {
  return apiFetch(`/api/cases/${caseId}/documents/${documentId}/summaries`);
}
