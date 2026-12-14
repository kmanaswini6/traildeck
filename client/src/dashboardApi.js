import { apiFetch } from "./api.js";

export function getDashboard() {
  return apiFetch("/api/dashboard");
}
