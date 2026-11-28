import { describe, expect, it } from "vitest";
import { runInboxAgent } from "../src/worker/agent/run";
import { ClassificationSchema } from "../src/worker/agent/schemas";
import { hitRateLimit } from "../src/worker/lib/rate-limit";
import { AiBudget } from "../src/worker/llm/budget";
import { DemoProvider } from "../src/worker/llm/demo";
import { WorkersAIProvider, extractJson, normalizeAiResponse, type AiRunner } from "../src/worker/llm/workers-ai";
import { memoryOrders, seed, toAgentEmail } from "./helpers";
import { createTestD1 } from "./sqlite-d1";

const MODEL = "@cf/zai-org/glm-4.7-flash";
const usage = { prompt_tokens: 1500, completion_tokens: 120 };
const toolCall = (name: string, args: unknown, id = name) => ({
  choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }],
  usage,
});
const text = (content: string) => ({ choices: [{ message: { role: "assistant", content } }], usage });

/** Scripted fake `AI` binding: answers JSON-schema requests and tool turns from queues. */
function scriptedAI(turns: unknown[], objects: Record<string, unknown[]>): AiRunner & { calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = [];
  return {
    calls,
    async run(_model, inputs) {
      calls.push(structuredClone(inputs));
      const rf = inputs.response_format as { json_schema?: { name: string } } | undefined;
      if (rf?.json_schema) {
        const next = objects[rf.json_schema.name]?.shift();
        return text(typeof next === "string" ? next : JSON.stringify(next));
      }
      return turns.shift() ?? text("Done.");
    },
  };
}

const classification = {
  category: "order_issue",
  confidence: 0.9,
  urgency: "high",
  sentiment: "negative",
  summary: "Duvet cover arrived in the wrong colour.",
  order_numbers: ["OT-10412"],
  reasoning: "Mentions order and wrong colour.",
};

function setup(ai: AiRunner, caps = { calls: 300, neurons: 4000 }) {
  const db = createTestD1();
  const budget = new AiBudget(db, caps);
  return { budget, llm: new WorkersAIProvider(ai, MODEL, budget) };
}

describe("Workers AI provider", () => {
  it("runs the real tool loop: classify → lookup_order → draft_reply, and meters usage", async () => {
    const ai = scriptedAI(
      [
        toolCall("classify_email", { why: "Label first." }),
        toolCall("lookup_order", { why: "Order mentioned.", order_number: "OT-10412", customer_email: null }),
        toolCall("draft_reply", { why: "Reply with order facts.", tone: "apologetic", order_number: "OT-10412", key_points: ["Ship correct colour"] }),
        text("Order issue handled; draft waiting for approval."),
      ],
      {
        classify_email: [classification],
        draft_reply: [{ subject: "Re: Wrong colour", body: "Hi Maya,\n\nSorry! Order OT-10412 ...\n\nWarmly,\nSam\nOlive & Thread" }],
      },
    );
    const { llm, budget } = setup(ai);
    const r = await runInboxAgent(toAgentEmail(seed("wrong-colour-duvet")), { llm, fallback: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" });
    expect(r.provider).toBe("workers-ai");
    expect(r.fallbackReason).toBeNull();
    expect(r.steps.map((s) => s.tool)).toEqual(["classify_email", "lookup_order", "draft_reply"]);
    expect(r.steps[1]!.why).toBe("Order mentioned.");
    expect(r.draft?.body).toContain("OT-10412");
    expect(r.summary).toMatch(/draft waiting/);
    // 4 loop turns + 2 structured-output calls, thinking disabled to save neurons
    const s = await budget.status();
    expect(s.calls).toBe(6);
    expect(s.neurons).toBeGreaterThan(0);
    expect(ai.calls[0]).toMatchObject({ chat_template_kwargs: { enable_thinking: false }, tool_choice: "auto" });
  });

  it("retries once on invalid tool calls, then falls back to demo rules and records why", async () => {
    const bad = toolCall("lookup_order", { why: "x", order_number: 42 });
    const ai = scriptedAI([bad, toolCall("nonexistent_tool", {})], {});
    const { llm } = setup(ai);
    const r = await runInboxAgent(toAgentEmail(seed("wrong-colour-duvet")), { llm, fallback: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" });
    // Second turn got the validation error back (the retry)
    const retryMsgs = ai.calls[1]!.messages as { role: string; content: string }[];
    expect(retryMsgs.at(-1)).toMatchObject({ role: "tool" });
    expect(retryMsgs.at(-1)!.content).toMatch(/Invalid call/);
    // Then the demo planner took over for this email
    expect(r.provider).toBe("demo");
    expect(r.fallbackReason).toMatch(/invalid tool calls after one retry/);
    expect(r.steps.map((s) => s.tool)).toEqual(["classify_email", "lookup_order", "draft_reply"]);
  });

  it("falls back when the model stops without classifying", async () => {
    const { llm } = setup(scriptedAI([text("I think this is fine.")], {}));
    const r = await runInboxAgent(toAgentEmail(seed("spam-seo")), { llm, fallback: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" });
    expect(r.provider).toBe("demo");
    expect(r.fallbackReason).toMatch(/without calling classify_email/);
    expect(r.classification?.category).toBe("spam");
  });

  it("trips the daily budget on a Workers AI error so later emails skip AI", async () => {
    const ai: AiRunner = { run: async () => { throw new Error("4006: you have used up your daily free allocation"); } };
    const { llm, budget } = setup(ai);
    const r = await runInboxAgent(toAgentEmail(seed("hotel-wholesale")), { llm, fallback: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" });
    expect(r.provider).toBe("demo");
    expect(r.fallbackReason).toMatch(/daily free allocation/);
    expect((await budget.status()).available).toBe(false);
    expect(await budget.reserve()).toBe(false);
  });

  it("never calls the model once the cap is reached", async () => {
    const ai = scriptedAI([], {});
    const { llm, budget } = setup(ai, { calls: 0, neurons: 4000 });
    const r = await runInboxAgent(toAgentEmail(seed("hotel-wholesale")), { llm, fallback: new DemoProvider(), orders: memoryOrders, businessName: "Olive & Thread" });
    expect(ai.calls).toHaveLength(0);
    expect(r.provider).toBe("demo");
    expect((await budget.status()).calls).toBe(0);
  });

  it("generateObject retries once with the validation error, then succeeds", async () => {
    const ai = scriptedAI([], { classify_email: ["```json\n{\"category\":\"nope\"}\n```", classification] });
    const { llm } = setup(ai);
    const out = await llm.generateObject({ name: "classify_email", description: "", schema: ClassificationSchema, system: "s", prompt: "p" });
    expect(out.category).toBe("order_issue");
    expect(ai.calls).toHaveLength(2);
    expect(JSON.stringify(ai.calls[1]!.messages)).toMatch(/That JSON was invalid/);
  });

  it("normalizes both OpenAI-style and legacy response shapes", () => {
    expect(normalizeAiResponse({ response: "hi", tool_calls: [{ name: "escalate", arguments: { why: "x" } }] })).toMatchObject({
      content: "hi",
      toolCalls: [{ name: "escalate", arguments: { why: "x" } }],
    });
    expect(extractJson('Sure! {"a":1} hope that helps')).toEqual({ a: 1 });
  });
});

describe("per-IP rate limit (D1)", () => {
  it("allows N requests per window, then blocks with Retry-After, and resets next window", async () => {
    const db = createTestD1();
    const t0 = Date.UTC(2026, 10, 28, 12, 0, 30);
    const win = 10 * 60_000;
    for (let i = 0; i < 15; i++) expect((await hitRateLimit(db, "ingest:1.2.3.4", 15, win, t0)).allowed).toBe(true);
    const blocked = await hitRateLimit(db, "ingest:1.2.3.4", 15, win, t0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect((await hitRateLimit(db, "ingest:5.6.7.8", 15, win, t0)).allowed).toBe(true);
    expect((await hitRateLimit(db, "ingest:1.2.3.4", 15, win, t0 + win)).allowed).toBe(true);
  });
});
