import type { z } from "zod";
import type { Order } from "../../shared/types";
import type { AgentToolDef, LLMProvider } from "../llm/types";
import { classifierSystemPrompt, draftSystemPrompt, emailPrompt, extractorSystemPrompt } from "./prompts";
import type { EmailLike } from "./rules";
import {
  ClassificationSchema,
  ClassifyInput,
  DraftReplyInput,
  DraftSchema,
  EscalateInput,
  ExtractInvoiceInput,
  InvoiceExtractionSchema,
  InvoiceSchema,
  LookupOrderInput,
  type ClassificationOutput,
  type Tone,
  type ValidInvoice,
} from "./schemas";
import { formatZodError } from "../llm/json-schema";

export interface AgentEmail extends EmailLike {
  id: string;
  toEmail: string;
  receivedAt: string;
}

export interface OrderLookup {
  find(query: { orderNumber: string | null; customerEmail: string | null }): Promise<Order[]>;
}

/** Mutable state the tools fill in during one agent run. */
export interface AgentState {
  classification: ClassificationOutput | null;
  invoice: ValidInvoice | null;
  orders: Order[];
  draft: { subject: string; body: string; tone: Tone } | null;
  escalation: { severity: "high" | "urgent"; reason: string } | null;
}

export interface ToolContext {
  email: AgentEmail;
  llm: LLMProvider;
  orders: OrderLookup;
  businessName: string;
  state: AgentState;
}

/** Thrown by a tool to return an is_error result the model can recover from. */
export class ToolError extends Error {}

export interface AgentTool<S extends z.ZodObject = z.ZodObject> extends AgentToolDef {
  inputSchema: S;
  run(input: z.infer<S>, ctx: ToolContext): Promise<unknown>;
}

const defineTool = <S extends z.ZodObject>(t: AgentTool<S>) => t as unknown as AgentTool;

export const classifyEmailTool = defineTool({
  name: "classify_email",
  description:
    "Classify the current email into one of: support, sales_lead, invoice, order_issue, newsletter, spam. Also returns urgency, sentiment, a one-line summary and any order numbers mentioned. Call this first for every email.",
  inputSchema: ClassifyInput,
  async run(_input, ctx) {
    const result = await ctx.llm.generateObject({
      name: "classify_email",
      description: "Email classification",
      schema: ClassificationSchema,
      system: classifierSystemPrompt(ctx.businessName),
      prompt: emailPrompt(ctx.email),
      context: { email: ctx.email },
    });
    ctx.state.classification = result;
    return result;
  },
});

export const extractInvoiceTool = defineTool({
  name: "extract_invoice",
  description:
    "Extract a supplier invoice from the current email: vendor, invoice number, total amount, currency, issue/due dates and line items. The result is validated; validation errors are returned so you can report them.",
  inputSchema: ExtractInvoiceInput,
  async run(_input, ctx) {
    const raw = await ctx.llm.generateObject({
      name: "extract_invoice",
      description: "Invoice extraction",
      schema: InvoiceExtractionSchema,
      system: extractorSystemPrompt(),
      prompt: emailPrompt(ctx.email),
      context: { email: ctx.email },
    });
    if (!raw.is_invoice) throw new ToolError("No invoice or bill was found in this email.");
    const parsed = InvoiceSchema.safeParse(raw);
    if (!parsed.success) throw new ToolError(`Extracted invoice failed validation: ${formatZodError(parsed.error)}`);
    ctx.state.invoice = parsed.data;
    return { saved: true, invoice: parsed.data };
  },
});

export const lookupOrderTool = defineTool({
  name: "lookup_order",
  description:
    "Search the shop's orders database by order number (e.g. OT-10412) and/or customer email. Returns matching orders with items, status, carrier, tracking number and dates.",
  inputSchema: LookupOrderInput,
  async run(input, ctx) {
    const orderNumber = input.order_number?.trim().toUpperCase() || null;
    const customerEmail = input.customer_email?.trim().toLowerCase() || null;
    if (!orderNumber && !customerEmail) throw new ToolError("Provide order_number or customer_email.");
    const found = await ctx.orders.find({ orderNumber, customerEmail });
    for (const o of found) {
      if (!ctx.state.orders.some((x) => x.orderNumber === o.orderNumber)) ctx.state.orders.push(o);
    }
    return {
      matches: found.length,
      orders: found.map((o) => ({ ...o, sender_is_customer: isSenderCustomer(o, ctx.email) })),
    };
  },
});

/** Privacy guard: order details may only go to the address the order was placed with. */
export function isSenderCustomer(order: Order, email: { fromEmail: string }): boolean {
  return order.customerEmail.trim().toLowerCase() === email.fromEmail.trim().toLowerCase();
}

/**
 * Some small models return the whole reply on one line. Restore the email layout:
 * greeting line, paragraphs, and the "Warmly, / Sam / <business>" sign-off.
 */
export function tidyDraftBody(body: string, business: string): string {
  let b = body.replace(/\r\n/g, "\n").trim();
  if (/\n/.test(b)) return b;
  b = b.replace(/^((?:Hi|Hello|Dear|Hey)\s+[^,.!?]{1,40},|[\p{Lu}][\p{L}'-]{1,30},)\s+/u, "$1\n\n");
  b = b.replace(/\s*\b(Warmly|Best|Kind regards|Thanks),\s*Sam\b\s*/i, `\n\n$1,\nSam\n`);
  if (b.endsWith(`Sam\n${business}`) === false && b.includes("\nSam\n")) b = `${b.slice(0, b.lastIndexOf("\nSam\n"))}\nSam\n${business}`;
  // Split the body into paragraphs of ~2 sentences.
  return b
    .split("\n\n")
    .map((p) => {
      if (/^(Warmly|Best|Kind regards|Thanks),/.test(p) || p.length < 200 || !/[.!?]\s/.test(p)) return p;
      const sentences = p.match(/[^.!?]+[.!?]+(?:\s+|$)/g) ?? [p];
      const chunks: string[] = [];
      for (let i = 0; i < sentences.length; i += 2) chunks.push(sentences.slice(i, i + 2).join("").trim());
      return chunks.join("\n\n");
    })
    .join("\n\n");
}

export const draftReplyTool = defineTool({
  name: "draft_reply",
  description:
    "Draft a tone-matched reply to the sender, using order data from lookup_order when relevant. The draft is NOT sent: it is queued for a human to edit, approve or reject. Do not use for invoices, newsletters or spam.",
  inputSchema: DraftReplyInput,
  async run(input, ctx) {
    const category = ctx.state.classification?.category ?? null;
    if (category === "spam" || category === "newsletter" || category === "invoice") {
      throw new ToolError(`Replies are not drafted for ${category} emails.`);
    }
    let order: Order | null = null;
    if (input.order_number) {
      const num = input.order_number.toUpperCase();
      order = ctx.state.orders.find((o) => o.orderNumber === num) ?? null;
      if (!order) order = (await ctx.orders.find({ orderNumber: num, customerEmail: null }))[0] ?? null;
    } else if (ctx.state.orders.length === 1) {
      order = ctx.state.orders[0]!;
    }
    // Never leak another customer's order details to whoever happens to quote the number.
    const verificationNeeded = order !== null && !isSenderCustomer(order, ctx.email);
    if (verificationNeeded) order = null;

    const draft = await ctx.llm.generateObject({
      name: "draft_reply",
      description: "Reply draft",
      schema: DraftSchema,
      system: draftSystemPrompt(ctx.businessName),
      prompt: `${emailPrompt(ctx.email)}

Tone: ${input.tone}
Key points to cover:
${input.key_points.map((p) => `- ${p}`).join("\n") || "- (none given)"}
${verificationNeeded ? "\nPRIVACY: the order number belongs to a different customer email. Do NOT reveal any order details; ask the sender to write from the address used at checkout or confirm the name and postcode on the order.\n" : ""}${ctx.state.escalation ? `\nThis email was escalated to the owner (${ctx.state.escalation.reason}); the reply may say Sam is personally handling it.\n` : ""}
Order data: ${order ? JSON.stringify(order) : "none found"}`,
      context: {
        email: ctx.email,
        category: category ?? "support",
        tone: input.tone,
        order,
        verificationNeeded,
        keyPoints: input.key_points,
        businessName: ctx.businessName,
      },
    });
    draft.body = tidyDraftBody(draft.body, ctx.businessName);
    ctx.state.draft = { subject: draft.subject, body: draft.body, tone: input.tone };
    return {
      status: "queued_for_human_approval",
      ...(verificationNeeded ? { privacy_guard: "Order details withheld: the sender is not the customer on file." } : {}),
      subject: draft.subject,
      body: draft.body,
    };
  },
});

export const escalateTool = defineTool({
  name: "escalate",
  description:
    "Flag the email for a human (urgent or angry customer, chargeback/legal threat, safety issue, or anything outside policy). Adds it to the owner's priority list.",
  inputSchema: EscalateInput,
  async run(input, ctx) {
    ctx.state.escalation = { severity: input.severity, reason: input.reason };
    return { flagged: true, severity: input.severity };
  },
});

export const AGENT_TOOLS: AgentTool[] = [
  classifyEmailTool,
  extractInvoiceTool,
  lookupOrderTool,
  draftReplyTool,
  escalateTool,
];
