import type { Order } from "../../shared/types";
import type { AgentLoopArgs, AgentLoopResult } from "../llm/types";
import { detectIssue, suggestTone, type EmailLike } from "./rules";
import type { ClassificationOutput, ValidInvoice } from "./schemas";

const KEY_POINTS: Record<ReturnType<typeof detectIssue>, string[]> = {
  wrong_item: ["Acknowledge we packed the wrong item", "Ship the correct item today by express", "Prepaid return label for the wrong one"],
  damaged: ["Apologise for the breakage", "Free replacement, no need to return broken pieces", "Offer refund as an alternative"],
  late: ["Share carrier + tracking facts", "Ship an express replacement now because of the deadline", "Customer keeps the original if it arrives"],
  address_change: ["Confirm whether the order has shipped", "Explain how the address will be updated"],
  return: ["Confirm 30-day return window", "Washed-once linen is accepted", "Offer exchange for another size"],
  other: ["Acknowledge the request", "Promise a follow-up within one business day"],
};

/**
 * Deterministic planner used in demo mode. It plays the role of the LLM in the
 * agent loop: it decides which tool to call next from the previous tool results,
 * using simple rules, and calls exactly the same tools as a real model would.
 */
export async function runDemoPlanner(args: AgentLoopArgs): Promise<AgentLoopResult> {
  const { email } = args.context as { email: EmailLike };
  let turns = 0;
  const call = async (name: string, input: Record<string, unknown>) => {
    turns++;
    return args.executeTool({ id: `demo_call_${turns}`, name, input });
  };
  const done = (finalText: string, stopReason = "end_turn"): AgentLoopResult => ({ finalText, turns, stopReason });

  // 1. Always classify first.
  const c = await call("classify_email", {
    why: "Every new email gets a label first so I know which workflow applies.",
  });
  if (c.isError) return done("Could not classify this email; leaving it for a human.", "error");
  const cls = c.output as ClassificationOutput;

  // 2. Branch on the category.
  switch (cls.category) {
    case "spam":
      return done("Marked as spam — suspicious marketing/phishing signals. No reply drafted.");
    case "newsletter":
      return done("Filed as a newsletter. Nothing to action.");
    case "invoice": {
      const r = await call("extract_invoice", {
        why: "It's a supplier bill, so I'll pull out the amount, due date and line items for the invoices table.",
      });
      if (r.isError) return done(`Looks like a bill but extraction failed: ${(r.output as { error: string }).error}`);
      const inv = (r.output as { invoice: ValidInvoice }).invoice;
      return done(
        `Logged invoice ${inv.invoice_number} from ${inv.vendor} for ${inv.amount.toFixed(2)} ${inv.currency}` +
          (inv.due_date ? `, due ${inv.due_date}.` : ".") +
          " No reply needed — schedule the payment.",
      );
    }
  }

  const text = `${email.subject}\n${email.bodyText}`;
  let order: Order | null = null;
  let verify = false;

  // 3. Look up the order for order issues (and support questions about a purchase).
  const aboutPurchase = /\b(bought|ordered|order|purchase[d]?|delivered|arrived)\b/i.test(text);
  if (cls.category === "order_issue" || (cls.category === "support" && aboutPurchase)) {
    const orderNumber = cls.order_numbers[0] ?? null;
    const r = await call("lookup_order", {
      why: orderNumber
        ? `The email mentions ${orderNumber}, so I'll fetch its status and shipping details before replying.`
        : "No order number in the email, so I'll search orders by the sender's address.",
      order_number: orderNumber,
      customer_email: orderNumber ? null : email.fromEmail,
    });
    if (!r.isError) {
      const orders = (r.output as { orders: Order[] }).orders;
      // Prefer the most recent order when searching by email.
      order = [...orders].sort((a, b) => b.orderedAt.localeCompare(a.orderedAt))[0] ?? null;
      if (order && order.customerEmail.toLowerCase() !== email.fromEmail.toLowerCase()) verify = true;
    }
  }

  // 4. Escalate angry / threatening / urgent emails before drafting.
  let escalated = false;
  if (cls.sentiment === "angry" || cls.urgency === "urgent") {
    const threat = /chargeback|dispute|legal|lawyer|review/i.test(text);
    await call("escalate", {
      why: "The sender is angry and the tone suggests this could become a chargeback or public complaint.",
      severity: "urgent",
      reason: threat
        ? "Customer threatens a chargeback / public reviews. Owner should approve the reply personally today."
        : "Very unhappy customer with a hard deadline. Owner should review before anything is sent.",
    });
    escalated = true;
  }

  // 5. Draft a tone-matched reply for the human approval queue.
  const tone = suggestTone(cls);
  const issue = detectIssue(text);
  const keyPoints =
    cls.category === "order_issue"
      ? KEY_POINTS[issue]
      : cls.category === "sales_lead"
        ? ["Thank them and share wholesale terms", "Mention lead times", "Propose a 20-minute call"]
        : ["Answer the question directly", "Keep it short and warm"];
  const d = await call("draft_reply", {
    why: verify
      ? `${order!.orderNumber} belongs to a different email address, so the reply asks the sender to verify instead of sharing order details.`
      : `Drafting ${/^[aeiou]/.test(tone) ? "an" : "a"} ${tone} reply${order ? ` grounded in order ${order.orderNumber}` : ""} for a human to approve.`,
    tone,
    order_number: order?.orderNumber ?? null,
    key_points: keyPoints,
  });

  const parts = [
    cls.category === "sales_lead" ? "New sales lead." : cls.category === "order_issue" ? "Order issue." : "Support question.",
    order ? `Found order ${order.orderNumber} (${order.status}).` : "",
    verify ? "Sender isn't the customer on file, so no order details were shared." : "",
    escalated ? "Escalated for a human." : "",
    d.isError ? "Draft failed." : "Reply drafted and waiting in Approve & send.",
  ];
  return done(parts.filter(Boolean).join(" "));
}
