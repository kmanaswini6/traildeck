import { apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function listTasks(params = {}) {
  return apiFetch(withQuery("/api/tasks", params));
}

export function createTask(body) {
  return apiFetch("/api/tasks", { method: "POST", body });
}

export function updateTask(id, body) {
  return apiFetch(`/api/tasks/${id}`, { method: "PATCH", body });
}

export function deleteTask(id) {
  return apiFetch(`/api/tasks/${id}`, { method: "DELETE" });
}

export function completeTask(id) {
  return apiFetch(`/api/tasks/${id}/complete`, { method: "POST", body: {} });
}

export function reopenTask(id) {
  return apiFetch(`/api/tasks/${id}/reopen`, { method: "POST", body: {} });
}
