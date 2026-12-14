import { apiFetch } from "./api.js";
import { withQuery } from "./apiQuery.js";

export function listClients(params = {}) {
  return apiFetch(withQuery("/api/clients", params));
}

export async function listAllClients() {
  const clients = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = await listClients({ page, pageSize: 100 });
    clients.push(...result.data);
    totalPages = result.totalPages;
    page += 1;
  } while (page <= totalPages);
  return clients;
}

export function createClient(body) {
  return apiFetch("/api/clients", { method: "POST", body });
}

export function getClient(id) {
  return apiFetch(`/api/clients/${id}`);
}

export function patchClient(id, body) {
  return apiFetch(`/api/clients/${id}`, { method: "PATCH", body });
}

export function inviteClient(id) {
  return apiFetch(`/api/clients/${id}/invite`, { method: "POST" });
}

export function deleteClient(id) {
  return apiFetch(`/api/clients/${id}`, { method: "DELETE" });
}
