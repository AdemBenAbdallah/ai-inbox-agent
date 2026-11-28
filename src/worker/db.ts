import type {
  AgentStep,
  Category,
  Classification,
  Draft,
  DraftStatus,
  EmailDetail,
  EmailListItem,
  Invoice,
  Order,
  Stats,
} from "../shared/types";
import { CATEGORIES } from "../shared/types";
import type { AgentRunResult } from "./agent/run";
import type { OrderLookup } from "./agent/tools";
import { buildSeedOrders } from "./seed/orders";

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
const parse = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== "string") return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

// ── seeding ──────────────────────────────────────────────────────────────────

let seeded: Promise<void> | null = null;

/** Insert the demo orders once per database (idempotent). */
export function ensureSeeded(db: D1Database): Promise<void> {
  seeded ??= (async () => {
    const row = await db.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>();
    if ((row?.n ?? 0) > 0) return;
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO orders (order_number, customer_name, customer_email, items_json, total, currency, status, carrier, tracking_number, ordered_at, shipped_at, delivered_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    await db.batch(
      buildSeedOrders().map((o) =>
        stmt.bind(o.orderNumber, o.customerName, o.customerEmail, JSON.stringify(o.items), o.total, o.currency, o.status, o.carrier, o.trackingNumber, o.orderedAt, o.shippedAt, o.deliveredAt),
      ),
    );
  })().catch((err) => {
    seeded = null;
    throw err;
  });
  return seeded;
}

// ── orders ───────────────────────────────────────────────────────────────────

interface OrderRow {
  order_number: string;
  customer_name: string;
  customer_email: string;
  items_json: string;
  total: number;
  currency: string;
  status: Order["status"];
  carrier: string | null;
  tracking_number: string | null;
  ordered_at: string;
  shipped_at: string | null;
  delivered_at: string | null;
}

const toOrder = (r: OrderRow): Order => ({
  orderNumber: r.order_number,
  customerName: r.customer_name,
  customerEmail: r.customer_email,
  items: parse(r.items_json, []),
  total: r.total,
  currency: r.currency,
  status: r.status,
  carrier: r.carrier,
  trackingNumber: r.tracking_number,
  orderedAt: r.ordered_at,
  shippedAt: r.shipped_at,
  deliveredAt: r.delivered_at,
});

export function d1OrderLookup(db: D1Database): OrderLookup {
  return {
    async find({ orderNumber, customerEmail }) {
      const { results } = await db
        .prepare(
          `SELECT * FROM orders
           WHERE (?1 IS NOT NULL AND order_number = ?1) OR (?2 IS NOT NULL AND lower(customer_email) = lower(?2))
           ORDER BY ordered_at DESC LIMIT 10`,
        )
        .bind(orderNumber, customerEmail)
        .all<OrderRow>();
      return results.map(toOrder);
    },
  };
}

// ── emails ───────────────────────────────────────────────────────────────────

interface EmailRow {
  id: string;
  from_name: string;
  from_email: string;
  to_email: string;
  subject: string;
  body_text: string;
  received_at: string;
  source: EmailListItem["source"];
  seed_key: string | null;
  status: EmailListItem["status"];
  category: Category | null;
  confidence: number | null;
  urgency: EmailListItem["urgency"];
  sentiment: EmailListItem["sentiment"];
  classification_json: string | null;
  agent_summary: string | null;
  escalated: number;
  escalation_reason: string | null;
  linked_orders_json: string | null;
  processing_ms: number | null;
  provider: EmailDetail["provider"];
  model: string | null;
  error: string | null;
  fallback_reason: string | null;
  read: number;
  has_invoice?: number;
  draft_status?: DraftStatus | null;
}

const LIST_SELECT = `SELECT e.*,
  EXISTS (SELECT 1 FROM invoices i WHERE i.email_id = e.id) AS has_invoice,
  (SELECT d.status FROM drafts d WHERE d.email_id = e.id ORDER BY d.created_at DESC LIMIT 1) AS draft_status
  FROM emails e`;

const toListItem = (r: EmailRow): EmailListItem => ({
  id: r.id,
  fromName: r.from_name,
  fromEmail: r.from_email,
  subject: r.subject,
  snippet: r.body_text.replace(/\s+/g, " ").slice(0, 140),
  receivedAt: r.received_at,
  source: r.source,
  status: r.status,
  category: r.category,
  urgency: r.urgency,
  sentiment: r.sentiment,
  escalated: r.escalated === 1,
  read: r.read === 1,
  hasInvoice: r.has_invoice === 1,
  draftStatus: r.draft_status ?? null,
});

export async function listEmails(db: D1Database): Promise<EmailListItem[]> {
  const { results } = await db.prepare(`${LIST_SELECT} ORDER BY e.received_at DESC LIMIT 200`).all<EmailRow>();
  return results.map(toListItem);
}

export async function insertEmail(
  db: D1Database,
  e: { id: string; fromName: string; fromEmail: string; toEmail: string; subject: string; bodyText: string; receivedAt: string; source: EmailListItem["source"]; seedKey?: string | null },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO emails (id, from_name, from_email, to_email, subject, body_text, received_at, source, seed_key, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing')`,
    )
    .bind(e.id, e.fromName, e.fromEmail, e.toEmail, e.subject, e.bodyText, e.receivedAt, e.source, e.seedKey ?? null)
    .run();
}

export async function getEmailRow(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM emails WHERE id = ?").bind(id).first<EmailRow>();
}

export async function getEmail(db: D1Database, id: string): Promise<EmailDetail | null> {
  const row = await db.prepare(`${LIST_SELECT} WHERE e.id = ?`).bind(id).first<EmailRow>();
  if (!row) return null;
  const [steps, invoice, draft] = await Promise.all([
    db.prepare("SELECT * FROM agent_steps WHERE email_id = ? ORDER BY step_index").bind(id).all<StepRow>(),
    db.prepare("SELECT * FROM invoices WHERE email_id = ? ORDER BY created_at DESC LIMIT 1").bind(id).first<InvoiceRow>(),
    db.prepare("SELECT * FROM drafts WHERE email_id = ? ORDER BY created_at DESC LIMIT 1").bind(id).first<DraftRow>(),
  ]);
  const c = parse<{
    category: Category; confidence: number; urgency: Classification["urgency"]; sentiment: Classification["sentiment"];
    summary: string; order_numbers: string[]; reasoning: string;
  } | null>(row.classification_json, null);
  return {
    ...toListItem(row),
    toEmail: row.to_email,
    bodyText: row.body_text,
    classification: c && {
      category: c.category,
      confidence: c.confidence,
      urgency: c.urgency,
      sentiment: c.sentiment,
      summary: c.summary,
      orderNumbers: c.order_numbers,
      reasoning: c.reasoning,
    },
    agentSummary: row.agent_summary,
    escalationReason: row.escalation_reason,
    processingMs: row.processing_ms,
    provider: row.provider,
    model: row.model,
    error: row.error,
    fallbackReason: row.fallback_reason,
    steps: steps.results.map(toStep),
    invoice: invoice ? toInvoice(invoice) : null,
    draft: draft ? toDraft(draft) : null,
    orders: parse<Order[]>(row.linked_orders_json, []),
  };
}

export async function markRead(db: D1Database, id: string, read: boolean) {
  await db.prepare("UPDATE emails SET read = ? WHERE id = ?").bind(read ? 1 : 0, id).run();
}

export async function markFailed(db: D1Database, id: string, error: string) {
  await db.prepare("UPDATE emails SET status = 'failed', error = ? WHERE id = ?").bind(error.slice(0, 1000), id).run();
}

/** Remove previous agent output for an email (before re-processing). */
export async function clearAgentOutput(db: D1Database, id: string) {
  await db.batch([
    db.prepare("DELETE FROM agent_steps WHERE email_id = ?").bind(id),
    db.prepare("DELETE FROM invoices WHERE email_id = ?").bind(id),
    db.prepare("DELETE FROM drafts WHERE email_id = ? AND status = 'pending'").bind(id),
    db.prepare("UPDATE emails SET status = 'processing', error = NULL, fallback_reason = NULL WHERE id = ?").bind(id),
  ]);
}

/** Persist everything one agent run produced, atomically. */
export async function saveAgentRun(db: D1Database, email: { id: string; fromEmail: string }, run: AgentRunResult) {
  const now = new Date().toISOString();
  const c = run.classification;
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE emails SET status = 'processed', category = ?, confidence = ?, urgency = ?, sentiment = ?, classification_json = ?,
           agent_summary = ?, escalated = ?, escalation_reason = ?, linked_orders_json = ?, processing_ms = ?, provider = ?, model = ?, fallback_reason = ?, error = NULL
         WHERE id = ?`,
      )
      .bind(
        c?.category ?? null,
        c?.confidence ?? null,
        c?.urgency ?? null,
        c?.sentiment ?? null,
        c ? JSON.stringify(c) : null,
        run.summary || null,
        run.escalation ? 1 : 0,
        run.escalation?.reason ?? null,
        JSON.stringify(run.orders),
        run.durationMs,
        run.provider,
        run.model,
        run.fallbackReason,
        email.id,
      ),
  ];
  const stepStmt = db.prepare(
    "INSERT INTO agent_steps (email_id, step_index, tool, why, input_json, output_json, is_error, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (const s of run.steps) {
    stmts.push(stepStmt.bind(email.id, s.index, s.tool, s.why, JSON.stringify(s.input), JSON.stringify(s.output), s.isError ? 1 : 0, s.durationMs));
  }
  if (run.invoice) {
    const inv = run.invoice;
    stmts.push(
      db
        .prepare(
          `INSERT INTO invoices (id, email_id, vendor, invoice_number, amount, currency, issue_date, due_date, line_items_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId("inv"), email.id, inv.vendor, inv.invoice_number, inv.amount, inv.currency, inv.issue_date, inv.due_date, JSON.stringify(inv.line_items), now),
    );
  }
  if (run.draft) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO drafts (id, email_id, to_email, subject, body, tone, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
        )
        .bind(newId("dr"), email.id, email.fromEmail, run.draft.subject, run.draft.body, run.draft.tone, now),
    );
  }
  await db.batch(stmts);
}

export async function seedKeysInInbox(db: D1Database): Promise<Set<string>> {
  const { results } = await db.prepare("SELECT seed_key FROM emails WHERE seed_key IS NOT NULL").all<{ seed_key: string }>();
  return new Set(results.map((r) => r.seed_key));
}

export async function resetInbox(db: D1Database) {
  await db.batch([
    db.prepare("DELETE FROM agent_steps"),
    db.prepare("DELETE FROM invoices"),
    db.prepare("DELETE FROM drafts"),
    db.prepare("DELETE FROM emails"),
  ]);
}

// ── steps / invoices / drafts ────────────────────────────────────────────────

interface StepRow {
  step_index: number;
  tool: string;
  why: string;
  input_json: string;
  output_json: string;
  is_error: number;
  duration_ms: number;
}
const toStep = (r: StepRow): AgentStep => ({
  index: r.step_index,
  tool: r.tool,
  why: r.why,
  input: parse(r.input_json, null),
  output: parse(r.output_json, null),
  isError: r.is_error === 1,
  durationMs: r.duration_ms,
});

interface InvoiceRow {
  id: string;
  email_id: string;
  vendor: string;
  invoice_number: string;
  amount: number;
  currency: string;
  issue_date: string | null;
  due_date: string | null;
  line_items_json: string;
  created_at: string;
}
const toInvoice = (r: InvoiceRow): Invoice => ({
  id: r.id,
  emailId: r.email_id,
  vendor: r.vendor,
  invoiceNumber: r.invoice_number,
  amount: r.amount,
  currency: r.currency,
  issueDate: r.issue_date,
  dueDate: r.due_date,
  lineItems: parse<{ description: string; quantity: number; unit_price: number; amount: number }[]>(r.line_items_json, []).map((li) => ({
    description: li.description,
    quantity: li.quantity,
    unitPrice: li.unit_price,
    amount: li.amount,
  })),
  createdAt: r.created_at,
});

export async function listInvoices(db: D1Database): Promise<Invoice[]> {
  const { results } = await db.prepare("SELECT * FROM invoices ORDER BY due_date IS NULL, due_date ASC").all<InvoiceRow>();
  return results.map(toInvoice);
}

interface DraftRow {
  id: string;
  email_id: string;
  to_email: string;
  subject: string;
  body: string;
  tone: string;
  status: DraftStatus;
  created_at: string;
  decided_at: string | null;
  send_result: string | null;
  email_subject?: string;
  from_name?: string;
  category?: Category | null;
  escalated?: number;
}
const toDraft = (r: DraftRow): Draft => ({
  id: r.id,
  emailId: r.email_id,
  toEmail: r.to_email,
  subject: r.subject,
  body: r.body,
  tone: r.tone,
  status: r.status,
  createdAt: r.created_at,
  decidedAt: r.decided_at,
  sendResult: r.send_result,
  ...(r.email_subject !== undefined
    ? { emailSubject: r.email_subject, fromName: r.from_name, category: r.category ?? null, escalated: r.escalated === 1 }
    : {}),
});

export async function listDrafts(db: D1Database, status?: DraftStatus): Promise<Draft[]> {
  const where = status ? "WHERE d.status = ?" : "";
  const stmt = db.prepare(
    `SELECT d.*, e.subject AS email_subject, e.from_name, e.category, e.escalated
     FROM drafts d JOIN emails e ON e.id = d.email_id ${where}
     ORDER BY e.escalated DESC, d.created_at DESC`,
  );
  const { results } = await (status ? stmt.bind(status) : stmt).all<DraftRow>();
  return results.map(toDraft);
}

export async function getDraft(db: D1Database, id: string): Promise<Draft | null> {
  const r = await db.prepare("SELECT * FROM drafts WHERE id = ?").bind(id).first<DraftRow>();
  return r ? toDraft(r) : null;
}

export async function updateDraftContent(db: D1Database, id: string, patch: { subject?: string; body?: string }) {
  await db
    .prepare("UPDATE drafts SET subject = COALESCE(?, subject), body = COALESCE(?, body) WHERE id = ? AND status = 'pending'")
    .bind(patch.subject ?? null, patch.body ?? null, id)
    .run();
}

export async function setDraftStatus(db: D1Database, id: string, status: DraftStatus, sendResult: string | null) {
  await db
    .prepare("UPDATE drafts SET status = ?, decided_at = ?, send_result = ? WHERE id = ?")
    .bind(status, new Date().toISOString(), sendResult, id)
    .run();
}

// ── stats ────────────────────────────────────────────────────────────────────

/** Rough manual-effort estimates (minutes) used for the "time saved" figure. */
export const MINUTES_SAVED = { triage: 1.5, invoice: 5, draft: 6, lookup: 2, escalation: 1 } as const;

export async function getStats(db: D1Database): Promise<Stats> {
  const [counts, cats, tools, totals] = await db.batch<Record<string, number | string | null>>([
    db.prepare(`SELECT
        (SELECT COUNT(*) FROM emails WHERE status = 'processed') AS processed,
        (SELECT COUNT(*) FROM emails WHERE escalated = 1) AS escalations,
        (SELECT COUNT(*) FROM invoices) AS invoices,
        (SELECT COUNT(*) FROM drafts WHERE status = 'pending') AS pending,
        (SELECT COUNT(*) FROM drafts WHERE status = 'sent') AS sent,
        (SELECT COUNT(*) FROM drafts WHERE status != 'rejected') AS useful_drafts,
        (SELECT COALESCE(AVG(processing_ms), 0) FROM emails WHERE status = 'processed') AS avg_ms`),
    db.prepare("SELECT category, COUNT(*) AS n FROM emails WHERE category IS NOT NULL GROUP BY category"),
    db.prepare("SELECT tool, COUNT(*) AS n FROM agent_steps WHERE is_error = 0 GROUP BY tool"),
    db.prepare("SELECT currency, SUM(amount) AS total FROM invoices GROUP BY currency ORDER BY total DESC"),
  ]);
  const c = (counts!.results[0] ?? {}) as Record<string, number>;
  const byCategory = Object.fromEntries(CATEGORIES.map((k) => [k, 0])) as Record<Category, number>;
  for (const r of cats!.results as { category: Category; n: number }[]) byCategory[r.category] = r.n;
  const toolCalls: Record<string, number> = {};
  for (const r of tools!.results as { tool: string; n: number }[]) toolCalls[r.tool] = r.n;

  const minutesSaved =
    (c.processed ?? 0) * MINUTES_SAVED.triage +
    (c.invoices ?? 0) * MINUTES_SAVED.invoice +
    (c.useful_drafts ?? 0) * MINUTES_SAVED.draft +
    (toolCalls.lookup_order ?? 0) * MINUTES_SAVED.lookup +
    (c.escalations ?? 0) * MINUTES_SAVED.escalation;

  return {
    emailsProcessed: c.processed ?? 0,
    minutesSaved: Math.round(minutesSaved),
    byCategory,
    draftsAwaitingApproval: c.pending ?? 0,
    draftsSent: c.sent ?? 0,
    escalations: c.escalations ?? 0,
    invoicesExtracted: c.invoices ?? 0,
    invoiceTotals: (totals!.results as { currency: string; total: number }[]).map((r) => ({ currency: r.currency, total: Math.round(r.total * 100) / 100 })),
    avgProcessingMs: Math.round(c.avg_ms ?? 0),
    toolCalls,
  };
}
