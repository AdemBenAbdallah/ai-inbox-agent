import type { AppStatus, Draft, DraftStatus, EmailDetail, EmailListItem, Invoice, Stats } from "../../shared/types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  status: () => request<AppStatus>("/status"),
  stats: () => request<Stats>("/stats"),
  emails: () => request<EmailListItem[]>("/emails"),
  email: (id: string) => request<EmailDetail>(`/emails/${id}`),
  markRead: (id: string, read = true) => request<{ ok: true }>(`/emails/${id}`, { method: "PATCH", body: json({ read }) }),
  reprocess: (id: string) => request<EmailDetail>(`/emails/${id}/reprocess`, { method: "POST" }),
  simulate: () => request<EmailDetail>("/demo/simulate", { method: "POST" }),
  resetDemo: () => request<{ ok: true; processed: number }>("/demo/reset", { method: "POST" }),
  ingestRaw: (raw: string) => request<EmailDetail>("/ingest/raw", { method: "POST", body: json({ raw }) }),
  drafts: (status?: DraftStatus) => request<Draft[]>(`/drafts${status ? `?status=${status}` : ""}`),
  updateDraft: (id: string, patch: { subject?: string; body?: string }) =>
    request<Draft>(`/drafts/${id}`, { method: "PATCH", body: json(patch) }),
  approveDraft: (id: string, patch: { subject?: string; body?: string }) =>
    request<Draft>(`/drafts/${id}/approve`, { method: "POST", body: json(patch) }),
  rejectDraft: (id: string) => request<Draft>(`/drafts/${id}/reject`, { method: "POST" }),
  invoices: () => request<Invoice[]>("/invoices"),
};
