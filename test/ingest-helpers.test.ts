import { describe, expect, it } from "vitest";
import { csvCell, invoicesToCsv } from "../src/worker/lib/csv";
import { htmlToText, parseRawEmail } from "../src/worker/lib/parse-email";
import { mapLimit } from "../src/worker/ingest";

describe("raw email parsing", () => {
  it("parses a pasted RFC 822 message", async () => {
    const raw = [
      "From: Ada Example <ada@shop.example>",
      "To: hello@oliveandthread.example",
      "Subject: Broken mug in order OT-10427",
      "Date: Fri, 27 Nov 2026 10:00:00 +0000",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Hi, one mug arrived broken.",
    ].join("\r\n");
    const e = await parseRawEmail(raw);
    expect(e).toMatchObject({
      from: "ada@shop.example",
      fromName: "Ada Example",
      to: "hello@oliveandthread.example",
      subject: "Broken mug in order OT-10427",
      receivedAt: "2026-11-27T10:00:00.000Z",
    });
    expect(e.text).toBe("Hi, one mug arrived broken.");
  });

  it("falls back to HTML bodies", () => {
    expect(htmlToText("<p>Hello&nbsp;<b>there</b></p><p>Line 2</p>")).toBe("Hello there\nLine 2");
  });
});

describe("CSV export", () => {
  it("escapes quotes/commas and neutralises formulas", () => {
    expect(csvCell('Kiln & Co., "Ceramics"')).toBe('"Kiln & Co., ""Ceramics"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-12.50")).toBe("-12.50");
  });

  it("renders one row per invoice with line items", () => {
    const csv = invoicesToCsv([
      {
        id: "inv_1",
        emailId: "em_1",
        vendor: "Flaxworks Mill",
        invoiceNumber: "FWM-1",
        amount: 2615,
        currency: "USD",
        issueDate: "2026-11-25",
        dueDate: "2026-12-03",
        lineItems: [{ description: "Linen", quantity: 2, unitPrice: 10, amount: 20 }],
        createdAt: "2026-11-28T00:00:00Z",
      },
    ]);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe("Flaxworks Mill,FWM-1,2615.00,USD,2026-11-25,2026-12-03,2 x Linen @ 10.00,em_1,2026-11-28T00:00:00Z");
  });
});

describe("mapLimit", () => {
  it("preserves order and bounds concurrency", async () => {
    let active = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBe(2);
  });
});
