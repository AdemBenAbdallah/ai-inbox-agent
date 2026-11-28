import { describe, expect, it } from "vitest";
import { AGENT_TOOLS } from "../src/worker/agent/tools";
import { selectProvider, type WorkersAIDeps } from "../src/worker/llm";
import { AiBudget, estimateNeurons, parseCaps } from "../src/worker/llm/budget";
import { toolJsonSchema } from "../src/worker/llm/json-schema";
import { createTestD1 } from "./sqlite-d1";

const fakeAI = { run: async () => ({}) };
const workersAI = (budget: AiBudget): WorkersAIDeps => ({ ai: fakeAI, budget });

describe("provider selection", () => {
  it("uses demo mode with no keys and no AI binding", async () => {
    expect((await selectProvider({})).provider.name).toBe("demo");
    expect((await selectProvider({ ANTHROPIC_API_KEY: "  " })).provider.name).toBe("demo");
  });

  it("prefers Anthropic, then OpenAI, honouring LLM_MODEL", async () => {
    const budget = new AiBudget(createTestD1(), { calls: 300, neurons: 4000 });
    const a = await selectProvider({ ANTHROPIC_API_KEY: "sk-ant-test", OPENAI_API_KEY: "sk-test" }, workersAI(budget));
    expect(a.provider.name).toBe("anthropic");
    expect(a.provider.model).toBe("claude-haiku-5-5");
    const o = await selectProvider({ OPENAI_API_KEY: "sk-test", LLM_MODEL: "gpt-x" }, workersAI(budget));
    expect(o.provider.name).toBe("openai");
    expect(o.provider.model).toBe("gpt-x");
  });

  it("uses free Workers AI when the binding exists and today's budget is available", async () => {
    const budget = new AiBudget(createTestD1(), { calls: 300, neurons: 4000 });
    const c = await selectProvider({}, workersAI(budget));
    expect(c.provider.name).toBe("workers-ai");
    expect(c.provider.model).toBe("@cf/zai-org/glm-4.7-flash");
    expect(c.note).toBeNull();
    const custom = await selectProvider({ WORKERS_AI_MODEL: "@cf/google/gemma-4-26b-a4b-it" }, workersAI(budget));
    expect(custom.provider.model).toBe("@cf/google/gemma-4-26b-a4b-it");
  });

  it("falls back to demo rules (with a note) once the daily cap is reached", async () => {
    const budget = new AiBudget(createTestD1(), { calls: 2, neurons: 4000 });
    expect(await budget.reserve()).toBe(true);
    expect(await budget.reserve()).toBe(true);
    const c = await selectProvider({}, workersAI(budget));
    expect(c.provider.name).toBe("demo");
    expect(c.note).toMatch(/cap reached \(2 calls\)/);
  });
});

describe("Workers AI daily budget (D1)", () => {
  it("reserves atomically up to the call cap", async () => {
    const budget = new AiBudget(createTestD1(), { calls: 3, neurons: 1e9 });
    const results = await Promise.all(Array.from({ length: 5 }, () => budget.reserve()));
    expect(results.filter(Boolean)).toHaveLength(3);
    const s = await budget.status();
    expect(s).toMatchObject({ calls: 3, available: false });
  });

  it("stops at the neuron budget", async () => {
    const budget = new AiBudget(createTestD1(), { calls: 300, neurons: 100 });
    expect(await budget.reserve()).toBe(true);
    await budget.addNeurons(120);
    expect(await budget.reserve()).toBe(false);
    expect((await budget.status()).reason).toMatch(/neuron budget reached \(~100 neurons\)/);
  });

  it("trips for the rest of the day on a Workers AI error, and resets the next UTC day", async () => {
    let now = new Date("2026-11-28T23:00:00Z");
    const budget = new AiBudget(createTestD1(), { calls: 300, neurons: 4000 }, () => now);
    await budget.trip("3036: account limit reached");
    expect(await budget.reserve()).toBe(false);
    expect((await budget.status()).reason).toMatch(/paused for today/);
    now = new Date("2026-11-29T00:01:00Z");
    expect(await budget.reserve()).toBe(true);
    expect((await budget.status()).available).toBe(true);
  });

  it("estimates neurons from published per-model rates (unknown models costed high)", () => {
    expect(estimateNeurons("@cf/zai-org/glm-4.7-flash", { prompt_tokens: 1_000_000, completion_tokens: 0 })).toBe(5500);
    expect(estimateNeurons("@cf/zai-org/glm-4.7-flash", { prompt_tokens: 2000, completion_tokens: 300 })).toBeCloseTo(21.92, 1);
    expect(estimateNeurons("@cf/some/new-model", { prompt_tokens: 0, completion_tokens: 1_000_000 })).toBe(204_805);
  });

  it("parses caps from env with safe defaults", () => {
    expect(parseCaps({})).toEqual({ calls: 300, neurons: 2500 });
    expect(parseCaps({ AI_DAILY_CAP: "50", AI_DAILY_NEURON_BUDGET: "nope" })).toEqual({ calls: 50, neurons: 2500 });
    expect(parseCaps({ AI_DAILY_NEURON_BUDGET: "500" })).toEqual({ calls: 300, neurons: 500 });
  });
});

describe("tool JSON schemas", () => {
  it("exposes the five agent tools as object schemas with a required `why`", () => {
    expect(AGENT_TOOLS.map((t) => t.name)).toEqual(["classify_email", "extract_invoice", "lookup_order", "draft_reply", "escalate"]);
    for (const t of AGENT_TOOLS) {
      const schema = toolJsonSchema(t.inputSchema);
      expect(schema.type).toBe("object");
      expect(schema).not.toHaveProperty("$schema");
      expect(schema.required).toContain("why");
    }
  });
});
