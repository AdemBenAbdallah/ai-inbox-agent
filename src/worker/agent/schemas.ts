import { z } from "zod";
import { CATEGORIES } from "../../shared/types";

// ─────────────────────────────────────────────────────────────────────────────
// Structured outputs. These "wire" schemas are what every LLM provider must
// return from generateObject(). They avoid optional fields and exotic
// constraints so they work with both Anthropic and OpenAI structured outputs;
// stricter business rules are enforced afterwards (see InvoiceSchema).
// ─────────────────────────────────────────────────────────────────────────────

export const ClassificationSchema = z.object({
  category: z.enum(CATEGORIES).describe("Best single category for the email"),
  confidence: z.number().describe("0..1 confidence in the category"),
  urgency: z.enum(["low", "normal", "high", "urgent"]),
  sentiment: z.enum(["positive", "neutral", "negative", "angry"]),
  summary: z.string().describe("One-sentence summary of what the sender wants"),
  order_numbers: z.array(z.string()).describe("Order numbers mentioned, e.g. OT-10412"),
  reasoning: z.string().describe("Short explanation of the signals behind the label"),
});
export type ClassificationOutput = z.infer<typeof ClassificationSchema>;

export const LineItemSchema = z.object({
  description: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  amount: z.number(),
});

export const InvoiceExtractionSchema = z.object({
  is_invoice: z.boolean().describe("False if the email does not contain an invoice or bill"),
  vendor: z.string().describe("Company that issued the invoice"),
  invoice_number: z.string(),
  amount: z.number().describe("Total amount due (number, no currency symbol)"),
  currency: z.string().describe("ISO 4217 code, e.g. USD, EUR, GBP"),
  issue_date: z.string().nullable().describe("YYYY-MM-DD or null"),
  due_date: z.string().nullable().describe("YYYY-MM-DD or null"),
  line_items: z.array(LineItemSchema),
});
export type InvoiceExtraction = z.infer<typeof InvoiceExtractionSchema>;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(s)), "must be a real date");

/** Business-rule validation applied to every extracted invoice before it is stored. */
export const InvoiceSchema = z
  .object({
    vendor: z.string().trim().min(2, "vendor is required"),
    invoice_number: z.string().trim().min(2, "invoice number is required"),
    amount: z.number().positive("amount must be > 0"),
    currency: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase())
      .pipe(z.string().regex(/^[A-Z]{3}$/, "currency must be a 3-letter ISO code")),
    issue_date: isoDate.nullable(),
    due_date: isoDate.nullable(),
    line_items: z.array(
      LineItemSchema.extend({
        description: z.string().trim().min(1),
        quantity: z.number().positive(),
      }),
    ),
  })
  .superRefine((inv, ctx) => {
    const sum = inv.line_items.reduce((s, li) => s + li.amount, 0);
    // Line items may exclude tax / freight, but they can never exceed the total.
    if (inv.line_items.length > 0 && sum - inv.amount > 0.01) {
      ctx.addIssue({
        code: "custom",
        path: ["line_items"],
        message: `line items add up to ${sum.toFixed(2)}, more than the total ${inv.amount.toFixed(2)}`,
      });
    }
  });
export type ValidInvoice = z.infer<typeof InvoiceSchema>;

export const TONES = ["apologetic", "empathetic", "friendly", "professional", "enthusiastic"] as const;
export type Tone = (typeof TONES)[number];

export const DraftSchema = z.object({
  subject: z.string(),
  body: z.string(),
});
export type DraftOutput = z.infer<typeof DraftSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Tool input schemas — the agent loop validates every tool call against these.
// Every tool takes a `why` so the UI can show the agent's reasoning per step.
// ─────────────────────────────────────────────────────────────────────────────

const why = z.string().describe("One short sentence: why you are calling this tool now");

export const ClassifyInput = z.object({ why });

export const ExtractInvoiceInput = z.object({ why });

export const LookupOrderInput = z.object({
  why,
  order_number: z.string().nullable().describe("Order number like OT-10412, or null"),
  customer_email: z.string().nullable().describe("Customer email to search by, or null"),
});

export const DraftReplyInput = z.object({
  why,
  tone: z.enum(TONES).describe("Tone that matches the sender's mood"),
  order_number: z.string().nullable().describe("Order the reply is about (after lookup_order), or null"),
  key_points: z.array(z.string()).describe("Facts / commitments the reply must cover"),
});

export const EscalateInput = z.object({
  why,
  severity: z.enum(["high", "urgent"]),
  reason: z.string().describe("What a human needs to know and do"),
});
