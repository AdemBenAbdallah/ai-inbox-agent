import { describe, expect, it } from "vitest";
import { runInboxAgent } from "../src/worker/agent/run";
import { tidyDraftBody } from "../src/worker/agent/tools";
import { DemoProvider } from "../src/worker/llm/demo";
import type { AgentLoopArgs, LLMProvider } from "../src/worker/llm/types";
import { memoryOrders, seed, toAgentEmail } from "./helpers";

const deps = { llm: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" };
const run = (key: string) => runInboxAgent(toAgentEmail(seed(key)), deps);
const tools = (r: Awaited<ReturnType<typeof run>>) => r.steps.map((s) => s.tool);

describe("inbox agent (demo planner, same tools as the LLM)", () => {
  it("customer complaint: classify → lookup_order → draft_reply grounded in the order", async () => {
    const r = await run("wrong-colour-duvet");
    expect(tools(r)).toEqual(["classify_email", "lookup_order", "draft_reply"]);
    expect(r.classification?.category).toBe("order_issue");
    expect(r.orders.map((o) => o.orderNumber)).toEqual(["OT-10412"]);
    expect(r.draft?.tone).toBe("apologetic");
    expect(r.draft?.body).toContain("OT-10412");
    expect(r.draft?.body).toMatch(/^Hi Maya,/);
    expect(r.escalation).toBeNull();
    expect(r.steps.every((s) => s.why.length > 10 && !s.isError)).toBe(true);
  });

  it("angry customer gets escalated before the reply is drafted, with tracking facts", async () => {
    const r = await run("where-is-my-order");
    expect(tools(r)).toEqual(["classify_email", "lookup_order", "escalate", "draft_reply"]);
    expect(r.escalation?.severity).toBe("urgent");
    expect(r.draft?.tone).toBe("empathetic");
    expect(r.draft?.body).toContain("9400 1118 9922 3344 5566 78");
  });

  it("handles a new (non-seed) complaint about a torn towel without inventing facts", async () => {
    const r = await runInboxAgent(
      {
        id: "t1",
        fromName: "Noah Feldman",
        fromEmail: "noah.feldman@inbox.example",
        toEmail: "hello@oliveandthread.example",
        subject: "Towels arrived with a tear - order OT-10450",
        bodyText: "One towel has a big tear along the hem. Pretty disappointed. Can you send a replacement?",
        receivedAt: new Date().toISOString(),
      },
      deps,
    );
    expect(r.classification?.category).toBe("order_issue");
    expect(r.orders[0]?.orderNumber).toBe("OT-10450");
    expect(r.draft?.body).toMatch(/replacement for the damaged item/);
    expect(r.draft?.body).not.toMatch(/photos/);
    expect(r.draft?.body).not.toMatch(/recently/);
  });

  it("privacy guard: never shares order details with someone who isn't the customer on file", async () => {
    const r = await runInboxAgent(
      {
        id: "t2",
        fromName: "Rosa Delgado",
        fromEmail: "rosa.delgado@mailbox.example",
        toEmail: "hello@oliveandthread.example",
        subject: "Napkins still not here - order OT-10433",
        bodyText: "The tracking hasn't moved for order OT-10433. Where is my order?",
        receivedAt: new Date().toISOString(),
      },
      deps,
    );
    const lookup = r.steps.find((s) => s.tool === "lookup_order")!;
    expect(JSON.stringify(lookup.output)).toContain('"sender_is_customer":false');
    const draft = r.steps.find((s) => s.tool === "draft_reply")!;
    expect(draft.output).toMatchObject({ privacy_guard: expect.any(String) });
    expect(r.draft?.body).toMatch(/For your privacy/);
    expect(r.draft?.body).not.toContain("1Z84A0W90312880551"); // Grace's tracking number
    expect(r.draft?.body).not.toContain("Napkins — Set of 6");
  });

  it("finds the order by sender email when no order number is given", async () => {
    const r = await run("change-address");
    const lookup = r.steps.find((s) => s.tool === "lookup_order");
    expect(lookup?.input).toMatchObject({ order_number: null, customer_email: "priya.raman@inbox.example" });
    expect(r.orders[0]?.orderNumber).toBe("OT-10423");
    expect(r.draft?.body).toMatch(/hasn't shipped yet/);
  });

  it("invoice: classify → extract_invoice, no reply", async () => {
    const r = await run("invoice-flaxworks");
    expect(tools(r)).toEqual(["classify_email", "extract_invoice"]);
    expect(r.invoice).toMatchObject({ vendor: "Flaxworks Mill", amount: 2615, currency: "USD" });
    expect(r.draft).toBeNull();
    expect(r.summary).toMatch(/FWM-2026-0187/);
  });

  it("sales lead gets an enthusiastic draft", async () => {
    const r = await run("hotel-wholesale");
    expect(tools(r)).toEqual(["classify_email", "draft_reply"]);
    expect(r.draft?.tone).toBe("enthusiastic");
    expect(r.draft?.body).toMatch(/wholesale/i);
  });

  it.each(["spam-giftcard", "newsletter-shopfront"])("%s: classify only, nothing else", async (key) => {
    const r = await run(key);
    expect(tools(r)).toEqual(["classify_email"]);
    expect(r.draft).toBeNull();
    expect(r.invoice).toBeNull();
  });
});

describe("tool execution guard rails", () => {
  // A scripted "model" that makes bad calls, to check validation + error results.
  class ScriptedProvider extends DemoProvider implements LLMProvider {
    results: { name: string; isError: boolean; output: unknown }[] = [];
    override async runAgentLoop(args: AgentLoopArgs) {
      const calls = [
        { name: "lookup_order", input: { why: "x", order_number: null, customer_email: null } },
        { name: "lookup_order", input: { why: "x", order_number: 42 } },
        { name: "delete_everything", input: {} },
        { name: "draft_reply", input: { why: "x", tone: "sarcastic", order_number: null, key_points: [] } },
        { name: "classify_email", input: { why: "classify" } },
        { name: "draft_reply", input: { why: "spam reply", tone: "friendly", order_number: null, key_points: [] } },
      ];
      for (const [i, c] of calls.entries()) {
        const r = await args.executeTool({ id: String(i), ...c });
        this.results.push({ name: c.name, ...r });
      }
      return { finalText: "done", turns: calls.length, stopReason: "end_turn" };
    }
  }

  it("returns is_error results for invalid input, unknown tools and policy violations", async () => {
    const llm = new ScriptedProvider();
    const r = await runInboxAgent(toAgentEmail(seed("spam-seo")), { ...deps, llm });
    expect(llm.results.map((x) => x.isError)).toEqual([true, true, true, true, false, true]);
    expect(JSON.stringify(llm.results[1]!.output)).toMatch(/Invalid input/);
    expect(JSON.stringify(llm.results[5]!.output)).toMatch(/not drafted for spam/);
    expect(r.steps).toHaveLength(6);
    expect(r.draft).toBeNull();
  });
});

describe("tidyDraftBody", () => {
  it("restores greeting, paragraphs and sign-off for one-line model output", () => {
    const one =
      "Daniel, I am so sorry your order OT-10418 is delayed. I understand these were a wedding gift. I have escalated your case. We will ship a replacement today at no cost to you, by overnight express. You will get the new tracking number within a few hours of dispatch. Warmly, Sam Olive & Thread";
    const out = tidyDraftBody(one, "Olive & Thread");
    expect(out.startsWith("Daniel,\n\nI am so sorry")).toBe(true);
    expect(out.endsWith("\n\nWarmly,\nSam\nOlive & Thread")).toBe(true);
    expect(out.split("\n\n").length).toBeGreaterThanOrEqual(4);
  });
  it("leaves already-formatted drafts alone", () => {
    const ok = "Hi Maya,\n\nThanks!\n\nWarmly,\nSam\nOlive & Thread";
    expect(tidyDraftBody(ok, "Olive & Thread")).toBe(ok);
  });
});
