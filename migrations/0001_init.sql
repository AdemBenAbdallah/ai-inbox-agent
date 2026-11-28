-- Core schema for the AI inbox agent.

CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  from_name TEXT NOT NULL,
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  received_at TEXT NOT NULL,
  source TEXT NOT NULL,
  seed_key TEXT,
  status TEXT NOT NULL DEFAULT 'processing',
  category TEXT,
  confidence REAL,
  urgency TEXT,
  sentiment TEXT,
  classification_json TEXT,
  agent_summary TEXT,
  escalated INTEGER NOT NULL DEFAULT 0,
  escalation_reason TEXT,
  linked_orders_json TEXT,
  processing_ms INTEGER,
  provider TEXT,
  model TEXT,
  error TEXT,
  read INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_emails_received ON emails (received_at DESC);
CREATE INDEX IF NOT EXISTS idx_emails_category ON emails (category);

CREATE TABLE IF NOT EXISTS agent_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_id TEXT NOT NULL REFERENCES emails (id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL,
  tool TEXT NOT NULL,
  why TEXT NOT NULL,
  input_json TEXT NOT NULL,
  output_json TEXT NOT NULL,
  is_error INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_steps_email ON agent_steps (email_id, step_index);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL REFERENCES emails (id) ON DELETE CASCADE,
  vendor TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL,
  issue_date TEXT,
  due_date TEXT,
  line_items_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL REFERENCES emails (id) ON DELETE CASCADE,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  tone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  decided_at TEXT,
  send_result TEXT
);
CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts (status);

CREATE TABLE IF NOT EXISTS orders (
  order_number TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  items_json TEXT NOT NULL,
  total REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL,
  carrier TEXT,
  tracking_number TEXT,
  ordered_at TEXT NOT NULL,
  shipped_at TEXT,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders (customer_email);
