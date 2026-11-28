// Types shared by the Worker API and the React client.

export const CATEGORIES = [
  "support",
  "sales_lead",
  "invoice",
  "order_issue",
  "newsletter",
  "spam",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  support: "Support",
  sales_lead: "Sales lead",
  invoice: "Invoice / bill",
  order_issue: "Order issue",
  newsletter: "Newsletter",
  spam: "Spam",
};

export type Urgency = "low" | "normal" | "high" | "urgent";
export type Sentiment = "positive" | "neutral" | "negative" | "angry";
export type EmailSource = "seed" | "simulated" | "paste" | "webhook" | "email-worker";
export type ProviderName = "anthropic" | "openai" | "workers-ai" | "demo";

export const ENGINE_LABELS: Record<ProviderName, string> = {
  anthropic: "Claude",
  openai: "OpenAI",
  "workers-ai": "Workers AI (free)",
  demo: "Demo rules",
};

export interface EmailListItem {
  id: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  source: EmailSource;
  status: "processing" | "processed" | "failed";
  category: Category | null;
  urgency: Urgency | null;
  sentiment: Sentiment | null;
  escalated: boolean;
  read: boolean;
  hasInvoice: boolean;
  draftStatus: DraftStatus | null;
}

export interface AgentStep {
  index: number;
  tool: string;
  why: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  durationMs: number;
}

export interface Classification {
  category: Category;
  confidence: number;
  urgency: Urgency;
  sentiment: Sentiment;
  summary: string;
  orderNumbers: string[];
  reasoning: string;
}

export interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface Invoice {
  id: string;
  emailId: string;
  vendor: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  lineItems: LineItem[];
  createdAt: string;
}

export type DraftStatus = "pending" | "sent" | "rejected";

export interface Draft {
  id: string;
  emailId: string;
  toEmail: string;
  subject: string;
  body: string;
  tone: string;
  status: DraftStatus;
  createdAt: string;
  decidedAt: string | null;
  sendResult: string | null;
  // Joined for the approval queue
  emailSubject?: string;
  fromName?: string;
  category?: Category | null;
  escalated?: boolean;
}

export interface Order {
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  items: { name: string; quantity: number; price: number }[];
  total: number;
  currency: string;
  status: "processing" | "shipped" | "delivered" | "returned" | "cancelled";
  carrier: string | null;
  trackingNumber: string | null;
  orderedAt: string;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface EmailDetail extends EmailListItem {
  toEmail: string;
  bodyText: string;
  classification: Classification | null;
  agentSummary: string | null;
  escalationReason: string | null;
  processingMs: number | null;
  provider: ProviderName | null;
  model: string | null;
  error: string | null;
  /** Set when the preferred engine didn't run (budget/cap, model error) and demo rules took over. */
  fallbackReason: string | null;
  steps: AgentStep[];
  invoice: Invoice | null;
  draft: Draft | null;
  orders: Order[];
}

export interface Stats {
  emailsProcessed: number;
  minutesSaved: number;
  byCategory: Record<Category, number>;
  draftsAwaitingApproval: number;
  draftsSent: number;
  escalations: number;
  invoicesExtracted: number;
  invoiceTotals: { currency: string; total: number }[];
  avgProcessingMs: number;
  toolCalls: Record<string, number>;
}

export interface AiBudgetInfo {
  calls: number;
  callCap: number;
  neurons: number;
  neuronCap: number;
  tripped: string | null;
}

export interface AppStatus {
  /** Engine that will process the next email. */
  provider: ProviderName;
  model: string;
  demoMode: boolean;
  /** Why the app is on demo rules even though an AI engine is configured. */
  engineNote: string | null;
  aiBudget: AiBudgetInfo | null;
  resendEnabled: boolean;
  businessName: string;
  seedPoolSize: number;
}

/** Shape accepted by POST /api/inbound (and produced by the raw-email parser / email() handler). */
export interface InboundEmail {
  from: string;
  fromName?: string;
  to?: string;
  subject: string;
  text: string;
  receivedAt?: string;
}
