const DAY = 86_400_000;

/** "@cf/zai-org/glm-4.7-flash" → "glm-4.7-flash" */
export const shortModel = (m: string | null | undefined) => (m ? m.split("/").pop() ?? m : "");

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = now - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Days from today (UTC date) until an ISO YYYY-MM-DD date. Negative = overdue. */
export function daysUntil(isoDate: string, now = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = isoDate.split("-").map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - today) / DAY);
}

export function dueLabel(isoDate: string | null): { text: string; tone: "overdue" | "soon" | "ok" | "none" } {
  if (!isoDate) return { text: "No due date", tone: "none" };
  const n = daysUntil(isoDate);
  if (n < 0) return { text: `Overdue ${-n}d`, tone: "overdue" };
  if (n === 0) return { text: "Due today", tone: "soon" };
  if (n <= 7) return { text: `Due in ${n}d`, tone: "soon" };
  return { text: `In ${n} days`, tone: "ok" };
}

export function shortDate(isoDate: string | null): string {
  if (!isoDate) return "—";
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function duration(ms: number | null): string {
  if (ms == null) return "—";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function minutesToHuman(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function initials(name: string): string {
  const parts = name.replace(/[—–].*$/, "").split(/\s+/).filter((p) => /^\p{L}/u.test(p));
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}
