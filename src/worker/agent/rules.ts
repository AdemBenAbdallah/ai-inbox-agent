// Deterministic, keyword/regex-based "model" used by the demo provider.
// It produces exactly the same Zod shapes as the real LLM providers, so the
// whole pipeline (and the tests) run offline with no API keys.

import type { Category, Order } from "../../shared/types";
import type { ClassificationOutput, DraftOutput, InvoiceExtraction, Tone } from "./schemas";

export interface EmailLike {
  fromName: string;
  fromEmail: string;
  subject: string;
  bodyText: string;
}

// ── helpers ──────────────────────────────────────────────────────────────────

export const ORDER_NUMBER_RE = /\bOT-\d{5}\b/gi;

export function findOrderNumbers(text: string): string[] {
  return [...new Set((text.match(ORDER_NUMBER_RE) ?? []).map((s) => s.toUpperCase()))];
}

export function firstName(name: string, email: string): string {
  const cleaned = name.split(/[—–|,]/)[0]?.trim() ?? "";
  if (/&|\b(team|co|inc|ltd|llc|store|shop|hotel|studio)\b/i.test(cleaned)) return "there";
  const first = cleaned.split(/\s+/)[0];
  if (first && /^[\p{L}'-]+$/u.test(first)) return first;
  const local = email.split("@")[0] ?? "there";
  const guess = local.split(/[._-]/)[0] ?? "there";
  return guess.length > 1 ? guess[0]!.toUpperCase() + guess.slice(1) : "there";
}

const fullText = (e: EmailLike) => `${e.subject}\n${e.bodyText}`;

// ── classification ───────────────────────────────────────────────────────────

type Signal = [RegExp, number];

const SIGNALS: Record<Category, Signal[]> = {
  spam: [
    [/\b(congratulations|lucky winner|you have been selected|you've been selected)\b/i, 3],
    [/\bgift card\b/i, 2],
    [/\bclick here\b/i, 2],
    [/\bguarantee[ds]?\b[^.]{0,40}\b(rank|results|#1|traffic)/i, 3],
    [/\b(#1 rankings?|rank #?1|backlinks)\b/i, 3],
    [/verify your (payment )?account/i, 4],
    [/\b(permanent )?suspension\b/i, 2],
    [/password and card details|confirm(ing)? your password/i, 4],
    [/\b(act now|limited time|special price|expires in \d+ hours)\b/i, 2],
    [/100% free|no purchase necessary/i, 2],
    [/^dear (website owner|merchant|customer|sir)/im, 2],
  ],
  newsletter: [
    [/\bunsubscribe\b/i, 4],
    [/\bnewsletter\b/i, 2],
    [/view (this email )?in your browser|read the full issue/i, 2],
    [/\bissue #?\d+\b/i, 2],
    [/\bdigest\b/i, 2],
    [/manage preferences/i, 2],
    [/you('re| are) receiving this/i, 2],
    [/\bmonthly (recap|edition)\b/i, 1],
  ],
  invoice: [
    [/\binvoice\b/i, 3],
    [/invoice\s*(no\.?|number|#)/i, 3],
    [/\b(amount|total|balance) due\b/i, 3],
    [/\b(due date|payment due|due:)/i, 2],
    [/\b(payment terms|net \d+)\b/i, 2],
    [/\bsubtotal\b/i, 1],
    [/\b(ACH|IBAN|bank transfer|remittance)\b/, 1],
    [/\d+\s*[x×]\s*[^\n]{0,60}[$€£]\s?\d/, 2],
    [/^\s*total\b[^\n]*[$€£]/im, 2],
  ],
  order_issue: [
    [ORDER_NUMBER_RE, 3],
    [/where is my order|hasn'?t arrived|not arrived|never arrived|still waiting/i, 3],
    [/\b(arrived|delivered)\b[^.]{0,60}\b(broken|cracked|damaged|wrong|smashed)\b/i, 3],
    [/\b(broken|cracked|damaged|smashed|torn|ripped|stained|faulty|defective)\b/i, 2],
    [/wrong (colou?r|size|item|product)/i, 3],
    [/\brefund\b/i, 2],
    [/\breturn\b|\bexchange\b/i, 2],
    [/\b(swap|replacement|replace)\b/i, 2],
    [/\btracking\b/i, 1],
    [/shipping address|change (the )?address|update the (shipping )?address/i, 3],
    [/\bmy order\b|placed an order/i, 2],
  ],
  sales_lead: [
    [/\bwholesale\b/i, 3],
    [/\b(stockist|retail partnership|partnership)\b/i, 3],
    [/\bbulk (pricing|order)|\bin bulk\b/i, 2],
    [/\bquote\b/i, 2],
    [/corporate gift|client gifts?/i, 3],
    [/price list|minimum order|\bMOQs?\b|lead times?/i, 2],
    [/purchasing manager|buyer for/i, 2],
    [/opening order/i, 2],
    [/\b\d{2,}\s+(?:[\w-]+\s+){0,3}(units|boards|duvet covers?|pillowcases?|mugs|rooms?)\b/i, 1],
  ],
  support: [
    [/\?/, 1],
    [/\bhow (do|can|long|should)\b|\bcan (they|it|i|you)\b|\bis it ok\b/i, 2],
    [/\bdo you (ship|deliver|offer|sell)\b/i, 3],
    [/\b(care|wash|washing|dryer|iron|line dry)\b/i, 2],
    [/\bquestion\b/i, 2],
    [/import duties|customs|how long does delivery/i, 2],
  ],
};

const ANGRY: RegExp[] = [
  /\b(unacceptable|ridiculous|furious|outrageous|disgusting|worst|scam|joke)\b/i,
  /\b(chargeback|dispute|lawyer|legal action|trading standards|report you)\b/i,
  /!!+|\?\?+/,
  /never (again|ordering|buying)|leave a review everywhere|leaving a review everywhere/i,
];
const NEGATIVE = /\b(disappointed|unfortunately|broken|cracked|damaged|wrong|upset|frustrat\w*|annoyed|problem|issue)\b/i;
const POSITIVE = /\b(love|thank you|thanks so much|lovely|beautiful|hooked|great)\b/i;
const DEADLINE = /\b(today|asap|urgent(ly)?|immediately|by (monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow)|next (week|saturday|sunday)|before my|in two weeks|within \d+ hours)\b/i;

function shoutingSubject(subject: string): boolean {
  const letters = subject.replace(/[^A-Za-z]/g, "");
  if (letters.length < 10) return false;
  const upper = letters.replace(/[^A-Z]/g, "").length;
  return upper / letters.length > 0.6;
}

export function classifyByRules(email: EmailLike): ClassificationOutput {
  const text = fullText(email);
  const scores = {} as Record<Category, number>;
  const hits: string[] = [];
  for (const [cat, signals] of Object.entries(SIGNALS) as [Category, Signal[]][]) {
    let score = 0;
    for (const [re, weight] of signals) {
      re.lastIndex = 0;
      const m = text.match(new RegExp(re.source, re.flags.replace("g", "")));
      if (m) {
        score += weight;
        if (weight >= 2) hits.push(`${cat}: "${m[0].trim().slice(0, 40)}"`);
      }
    }
    scores[cat] = score;
  }

  const ranked = (Object.entries(scores) as [Category, number][]).sort((a, b) => b[1] - a[1]);
  const [topCat, topScore] = ranked[0]!;
  const second = ranked[1]?.[1] ?? 0;
  const category: Category = topScore === 0 ? "support" : topCat;
  const confidence = topScore === 0 ? 0.4 : Math.min(0.97, Math.max(0.55, topScore / (topScore + second + 1) + 0.25));

  const angryHits = ANGRY.filter((re) => re.test(text)).length + (shoutingSubject(email.subject) ? 1 : 0);
  const sentiment: ClassificationOutput["sentiment"] =
    category === "spam" || category === "newsletter" || category === "invoice"
      ? "neutral"
      : angryHits >= 2
        ? "angry"
        : NEGATIVE.test(text)
          ? "negative"
          : POSITIVE.test(text)
            ? "positive"
            : "neutral";

  let urgency: ClassificationOutput["urgency"] = "normal";
  if (category === "spam" || category === "newsletter") urgency = "low";
  else if (sentiment === "angry" || /chargeback|legal action|lawyer/i.test(text)) urgency = "urgent";
  else if (DEADLINE.test(text) || (category === "order_issue" && sentiment === "negative")) urgency = "high";

  const orderNumbers = findOrderNumbers(text);
  const topHits = hits.filter((h) => h.startsWith(category)).slice(0, 3);

  return {
    category,
    confidence: Math.round(confidence * 100) / 100,
    urgency,
    sentiment,
    summary: summarize(email, category, orderNumbers),
    order_numbers: orderNumbers,
    reasoning:
      topScore === 0
        ? "No strong signals; defaulting to support so a human sees it."
        : `Matched ${topHits.join(", ") || category}; ${category} scored ${topScore} vs next best ${second}.` +
          (sentiment === "angry" ? " Strong anger / escalation language detected." : ""),
  };
}

function summarize(email: EmailLike, category: Category, orders: string[]): string {
  const who = email.fromName || email.fromEmail;
  const ref = orders.length ? ` (${orders.join(", ")})` : "";
  switch (category) {
    case "order_issue":
      return `${who} needs help with an order${ref}: ${email.subject.replace(/\s*[—–-]?\s*\(?OT-\d{5}\)?/gi, "").trim()}.`;
    case "support":
      return `${who} asks: ${email.subject}.`;
    case "sales_lead":
      return `Potential B2B deal from ${who}: ${email.subject}.`;
    case "invoice":
      return `Supplier bill from ${who}: ${email.subject}.`;
    case "newsletter":
      return `Newsletter from ${who} — no action needed.`;
    case "spam":
      return `Unsolicited / suspicious message from ${who} — ignore.`;
  }
}

// ── invoice extraction ───────────────────────────────────────────────────────

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export function parseMoney(s: string): number {
  return Number.parseFloat(s.replace(/[,\s]/g, ""));
}

/** Parse "2026-12-03", "December 3, 2026" or "3 December 2026" to YYYY-MM-DD. */
export function parseDate(s: string): string | null {
  const iso = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const pad = (n: number) => String(n).padStart(2, "0");
  const mdy = s.match(/\b([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (mdy) {
    const m = MONTHS.findIndex((x) => x.startsWith(mdy[1]!.toLowerCase().slice(0, 3)));
    if (m >= 0) return `${mdy[3]}-${pad(m + 1)}-${pad(Number(mdy[2]))}`;
  }
  const dmy = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})\b/);
  if (dmy) {
    const m = MONTHS.findIndex((x) => x.startsWith(dmy[2]!.toLowerCase().slice(0, 3)));
    if (m >= 0) return `${dmy[3]}-${pad(m + 1)}-${pad(Number(dmy[1]))}`;
  }
  return null;
}

const SYMBOL_TO_CODE: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP" };
const AMOUNT = String.raw`(-?[€$£])?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(USD|EUR|GBP|CAD|AUD)?`;

function firstDateAfter(text: string, label: RegExp): string | null {
  const re = new RegExp(String.raw`(?:${label.source})\s*:?\s*([^\n]+)`, "gi");
  for (const m of text.matchAll(re)) {
    const d = parseDate(m[1] ?? "");
    if (d) return d;
  }
  return null;
}

export function extractInvoiceByRules(email: EmailLike): InvoiceExtraction {
  const text = email.bodyText;
  const all = fullText(email);

  const numberMatch =
    all.match(/invoice\s*(?:number|no\.?|#)\s*:?\s*#?\s*([A-Z0-9][A-Z0-9\-/]{2,})/i) ??
    all.match(/\binvoice\s+#?([A-Z]*-?\d[\w\-/]{2,})/i);
  const invoiceNumber = numberMatch?.[1]?.replace(/[.,;:]$/, "") ?? "";

  let amount = 0;
  let currency = "";
  const amountLabels = [/(?:total|amount|balance)\s+due/i, /(?<!sub)\btotal\b/i];
  for (const label of amountLabels) {
    const re = new RegExp(String.raw`${label.source}\s*:?\s*${AMOUNT}`, "i");
    const m = text.match(re);
    if (m && m[2]) {
      amount = parseMoney(m[2]);
      currency = m[3] ?? (m[1] ? SYMBOL_TO_CODE[m[1].replace("-", "")] ?? "" : "");
      break;
    }
  }
  if (!currency) {
    const code = text.match(/\b(USD|EUR|GBP|CAD|AUD)\b/);
    const sym = text.match(/[€$£]/);
    currency = code?.[1] ?? (sym ? SYMBOL_TO_CODE[sym[0]]! : "USD");
  }

  const dueDate = firstDateAfter(text, /due date|payment due(?: by)?|due(?: by)?|pay by/);
  const issueDate = firstDateAfter(text, /invoice date|issued(?: on)?|(?<!due )\bdate/);

  const lineItems: InvoiceExtraction["line_items"] = [];
  const money = String.raw`-?[€$£]?\s*(-?\d[\d,]*(?:\.\d+)?)`;
  const styleA = new RegExp(String.raw`^\s*[-•*]?\s*(.+?)\s+[—–-]\s+(\d+(?:\.\d+)?)\s*[×x]\s*${money}\s*=\s*${money}`);
  const styleC = new RegExp(String.raw`^\s*(\d+(?:\.\d+)?)\s*[×x]\s+(.+?)\s*@\s*${money}(?:\s*=\s*${money})?`);
  for (const line of text.split("\n")) {
    const a = line.match(styleA);
    if (a) {
      lineItems.push({ description: a[1]!.trim(), quantity: Number(a[2]), unit_price: parseMoney(a[3]!), amount: parseMoney(a[4]!) });
      continue;
    }
    const c = line.match(styleC);
    if (c) {
      const qty = Number(c[1]);
      const unit = parseMoney(c[3]!);
      lineItems.push({ description: c[2]!.trim(), quantity: qty, unit_price: unit, amount: c[4] ? parseMoney(c[4]) : Math.round(qty * unit * 100) / 100 });
      continue;
    }
    if (line.includes("|")) {
      const cells = line.split("|").map((s) => s.trim());
      if (cells.length >= 4 && /^\d+(\.\d+)?$/.test(cells[1]!)) {
        const unit = parseMoney(cells[2]!.replace(/[€$£]/g, ""));
        const amt = parseMoney(cells[3]!.replace(/[€$£]/g, ""));
        if (!Number.isNaN(unit) && !Number.isNaN(amt)) {
          lineItems.push({ description: cells[0]!, quantity: Number(cells[1]), unit_price: unit, amount: amt });
        }
      }
    }
  }

  if (!amount && lineItems.length) amount = Math.round(lineItems.reduce((s, li) => s + li.amount, 0) * 100) / 100;

  const vendor = (email.fromName || email.fromEmail.split("@")[1]?.split(".")[0] || "").trim();
  return {
    is_invoice: Boolean(invoiceNumber && amount > 0),
    vendor,
    invoice_number: invoiceNumber,
    amount,
    currency,
    issue_date: issueDate,
    due_date: dueDate,
    line_items: lineItems,
  };
}

// ── reply drafting ───────────────────────────────────────────────────────────

export type IssueType = "wrong_item" | "damaged" | "late" | "address_change" | "return" | "other";

export function detectIssue(text: string): IssueType {
  if (/wrong (colou?r|size|item|product)|not the .{0,30} i ordered/i.test(text)) return "wrong_item";
  if (/\b(broken|cracked|damaged|smashed|torn|tear|ripped|stain(ed)?|faulty|defective)\b/i.test(text)) return "damaged";
  if (/where is my order|hasn'?t (arrived|moved)|not arrived|never arrived|tracking hasn'?t|still waiting/i.test(text)) return "late";
  if (/shipping address|change (the )?address|update the (shipping )?address|old (flat|address)/i.test(text)) return "address_change";
  if (/\breturn\b|\bexchange\b/i.test(text)) return "return";
  return "other";
}

export function suggestTone(c: Pick<ClassificationOutput, "category" | "sentiment">): Tone {
  if (c.sentiment === "angry") return "empathetic";
  if (c.category === "order_issue" && c.sentiment === "negative") return "apologetic";
  if (c.category === "sales_lead") return "enthusiastic";
  if (c.category === "order_issue") return "friendly";
  return "friendly";
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : "recently";

export interface DraftRuleInput {
  email: EmailLike;
  category: Category;
  tone: Tone;
  order: Order | null;
  /** The quoted order belongs to another email address — ask the sender to verify instead. */
  verificationNeeded?: boolean;
  keyPoints: string[];
  businessName: string;
}

export function draftByRules(input: DraftRuleInput): DraftOutput {
  const { email, category, tone, order } = input;
  const name = firstName(email.fromName, email.fromEmail);
  const text = fullText(email);
  const subject = /^re:/i.test(email.subject) ? email.subject : `Re: ${email.subject}`;
  const sign = `Warmly,\nSam\n${input.businessName}`;
  const opener: Record<Tone, string> = {
    apologetic: "I'm so sorry about this — that's not the experience we want anyone to have.",
    empathetic: "I completely understand your frustration, and I'm sorry we've let you down here. You deserve a real answer, so here it is.",
    friendly: "Thanks so much for getting in touch!",
    professional: "Thank you for your message.",
    enthusiastic: "Thank you so much for reaching out — we'd love to work with you!",
  };

  const paras: string[] = [];

  if (category === "order_issue" && input.verificationNeeded) {
    paras.push(
      "For your privacy, I can only share order details with the email address the order was placed with, and this message came from a different address.",
      "Could you reply from the email you used at checkout, or confirm the full name and delivery postcode on the order? As soon as I can verify it, I'll look into this right away.",
    );
  } else if (category === "order_issue") {
    if (!order) {
      paras.push(
        "I couldn't find an order under this email address. Could you reply with your order number (it starts with OT- and is in your confirmation email)? As soon as I have it I'll sort this out for you.",
      );
    } else {
      const item = order.items[0]?.name ?? "your items";
      const issue = detectIssue(text);
      switch (issue) {
        case "wrong_item":
          paras.push(
            `I've checked order ${order.orderNumber} and you're absolutely right — you ordered the ${item}, and we packed the wrong one. That's our mistake.`,
            "I've already arranged for the correct item to ship today by express at no cost, so it reaches you well before your visit. A prepaid return label for the wrong one is attached — there's no rush to send it back.",
          );
          break;
        case "damaged": {
          const photos = /\b(photos?|pictures?|attached)\b/i.test(text) ? "Thank you for the photos. " : "";
          const when = order.deliveredAt ? `was delivered on ${fmtDate(order.deliveredAt)} and` : "just arrived and";
          paras.push(
            `${photos}I've pulled up order ${order.orderNumber} (${item}) — it ${when} clearly wasn't in the condition it left our studio.`,
            "We'll send a replacement for the damaged item right away, free of charge, and there's no need to send the damaged one back. If you'd rather have a refund for it instead, just reply and I'll process it the same day.",
          );
          break;
        }
        case "late":
          paras.push(
            `Order ${order.orderNumber} (${item}) left us on ${fmtDate(order.shippedAt)} with ${order.carrier ?? "the carrier"}, tracking ${order.trackingNumber ?? "pending"}. You're right that the tracking has stalled, which usually means the parcel is stuck at a sorting facility.`,
            "Because of your deadline, I'm not going to wait on the carrier: I'm shipping a replacement today by overnight express, at our cost. You'll have the new tracking number within a few hours. If the original turns up, please keep it with our apologies.",
          );
          break;
        case "address_change":
          paras.push(
            order.status === "processing"
              ? `Good news — order ${order.orderNumber} hasn't shipped yet, so we can still change the delivery address. I've passed your new address to our packing team and you'll get a confirmation email once it's updated.`
              : `Order ${order.orderNumber} has already shipped with ${order.carrier ?? "the carrier"} (tracking ${order.trackingNumber ?? "pending"}), so we can't edit it on our side, but you can request a redirect directly with the carrier using that tracking number. Let me know if you'd like me to do it for you.`,
          );
          break;
        case "return":
          paras.push(
            `Of course. Order ${order.orderNumber} (${item}) is within our 30-day return window, and washed-once linen is absolutely fine to return or exchange.`,
            "I've attached a prepaid return label. If you'd prefer to exchange for a different size instead, just tell me which one and I'll ship it as soon as your return is scanned.",
          );
          break;
        default:
          paras.push(
            `I've pulled up order ${order.orderNumber} — it's currently ${order.status}${order.trackingNumber ? ` (tracking ${order.trackingNumber})` : ""}. I'll look into this personally and update you within one business day.`,
          );
      }
    }
  } else if (category === "sales_lead") {
    paras.push(
      "Our wholesale pricing is 45% off retail, with a $500 minimum opening order and free freight over $2,000. Standard lead time is 3–4 weeks, or 6–8 weeks for custom colours, engraving or larger hospitality runs.",
      "I've attached our current wholesale catalogue and price list. Would you be free for a 20-minute call this week? I'm happy to walk through quantities, timelines and samples.",
    );
  } else if (/\b(wash|dryer|iron|care)\b/i.test(text)) {
    paras.push(
      "Great question! Our linen is pre-washed, so you can machine wash it at 40°C (104°F) with a mild detergent. Tumble dry on low until just damp, then hang to finish — that keeps it soft and avoids over-shrinking.",
      "You can iron on medium-high while slightly damp if you like a crisp look, though most people love the relaxed, lived-in texture.",
    );
  } else if (/\b(ship|deliver|shipping|delivery)\b/i.test(text)) {
    paras.push(
      "Yes, we ship to Canada! Delivery usually takes 5–8 business days with tracking, and shipping is a flat $18 (free over $200).",
      "Orders ship DDP, so duties and taxes are calculated at checkout — no surprise fees at the door.",
    );
  } else {
    paras.push("I've read through your message and will get back to you with a full answer within one business day.");
  }

  const greeting = `Hi ${name},`;
  return {
    subject,
    body: [greeting, opener[tone], ...paras, sign].join("\n\n"),
  };
}
