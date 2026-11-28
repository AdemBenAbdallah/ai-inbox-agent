import { describe, expect, it } from "vitest";
import { extractInvoiceByRules, parseDate } from "../src/worker/agent/rules";
import { InvoiceExtractionSchema, InvoiceSchema } from "../src/worker/agent/schemas";
import { DemoProvider } from "../src/worker/llm/demo";
import { seed, toAgentEmail } from "./helpers";

const extract = (key: string) =>
  new DemoProvider().generateObject({
    name: "extract_invoice",
    description: "",
    schema: InvoiceExtractionSchema,
    system: "",
    prompt: "",
    context: { email: toAgentEmail(seed(key)) },
  });

describe("demo invoice extraction", () => {
  it("extracts a dash-style invoice (Flaxworks)", async () => {
    const inv = await extract("invoice-flaxworks");
    expect(inv).toMatchObject({
      is_invoice: true,
      vendor: "Flaxworks Mill",
      invoice_number: "FWM-2026-0187",
      amount: 2615,
      currency: "USD",
      issue_date: "2026-11-25",
      due_date: "2026-12-03",
    });
    expect(inv.line_items).toHaveLength(3);
    expect(inv.line_items[0]).toEqual({ description: "Belgian linen, natural, 280cm width", quantity: 120, unit_price: 11.5, amount: 1380 });
    expect(InvoiceSchema.safeParse(inv).success).toBe(true);
  });

  it("extracts a pipe-table invoice (Parcelkite)", async () => {
    const inv = await extract("invoice-parcelkite");
    expect(inv.invoice_number).toBe("PK-55821");
    expect(inv.amount).toBe(412.6);
    expect(inv.due_date).toBe("2026-12-10");
    expect(inv.line_items.map((l) => l.quantity)).toEqual([46, 5, 2]);
    const sum = inv.line_items.reduce((s, l) => s + l.amount, 0);
    expect(sum).toBeCloseTo(412.6, 2);
  });

  it("extracts a 'qty x item @ price' invoice (Kiln & Co.)", async () => {
    const inv = await extract("invoice-kiln");
    expect(inv.invoice_number).toBe("2026-114");
    expect(inv.amount).toBe(832);
    expect(inv.due_date).toBe("2026-11-30");
    expect(inv.issue_date).toBe("2026-11-16");
    expect(inv.line_items).toHaveLength(3);
  });

  it("extracts a EUR invoice with day-month dates (Atelier Lumen)", async () => {
    const inv = await extract("invoice-atelier-lumen");
    expect(inv).toMatchObject({ invoice_number: "AL-0942", amount: 1550, currency: "EUR", due_date: "2026-11-26" });
    expect(inv.line_items).toHaveLength(3);
  });

  it("reports non-invoices", () => {
    const inv = extractInvoiceByRules(toAgentEmail(seed("apron-care")));
    expect(inv.is_invoice).toBe(false);
  });

  it("parses common date formats", () => {
    expect(parseDate("2026-12-03")).toBe("2026-12-03");
    expect(parseDate("December 3, 2026")).toBe("2026-12-03");
    expect(parseDate("3 December 2026")).toBe("2026-12-03");
    expect(parseDate("28 days")).toBeNull();
  });
});

describe("InvoiceSchema business rules", () => {
  const base = {
    vendor: "Acme Linen",
    invoice_number: "A-1",
    amount: 100,
    currency: "usd",
    issue_date: null,
    due_date: "2026-12-01",
    line_items: [{ description: "Linen", quantity: 2, unit_price: 40, amount: 80 }],
  };

  it("normalises currency to upper case", () => {
    expect(InvoiceSchema.parse(base).currency).toBe("USD");
  });

  it("rejects line items that exceed the total", () => {
    const r = InvoiceSchema.safeParse({ ...base, amount: 50 });
    expect(r.success).toBe(false);
  });

  it("rejects bad currency codes, dates and non-positive amounts", () => {
    expect(InvoiceSchema.safeParse({ ...base, currency: "dollars" }).success).toBe(false);
    expect(InvoiceSchema.safeParse({ ...base, due_date: "12/01/2026" }).success).toBe(false);
    expect(InvoiceSchema.safeParse({ ...base, amount: 0, line_items: [] }).success).toBe(false);
  });
});
