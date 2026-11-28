import type { Invoice } from "../../shared/types";

export function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  // Quote when needed; neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function invoicesToCsv(invoices: Invoice[]): string {
  const header = ["vendor", "invoice_number", "amount", "currency", "issue_date", "due_date", "line_items", "email_id", "extracted_at"];
  const rows = invoices.map((inv) => [
    inv.vendor,
    inv.invoiceNumber,
    inv.amount.toFixed(2),
    inv.currency,
    inv.issueDate ?? "",
    inv.dueDate ?? "",
    inv.lineItems.map((li) => `${li.quantity} x ${li.description} @ ${li.unitPrice.toFixed(2)}`).join("; "),
    inv.emailId,
    inv.createdAt,
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
