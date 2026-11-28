import { describe, expect, it } from "vitest";
import { getProvider } from "../src/worker/llm";
import { toolJsonSchema } from "../src/worker/llm/json-schema";
import { AGENT_TOOLS } from "../src/worker/agent/tools";

describe("provider selection", () => {
  it("uses demo mode with no keys", () => {
    expect(getProvider({}).name).toBe("demo");
    expect(getProvider({ ANTHROPIC_API_KEY: "  " }).name).toBe("demo");
  });
  it("prefers Anthropic, then OpenAI, honouring LLM_MODEL", () => {
    const a = getProvider({ ANTHROPIC_API_KEY: "sk-ant-test", OPENAI_API_KEY: "sk-test" });
    expect(a.name).toBe("anthropic");
    expect(a.model).toBe("claude-haiku-5-5");
    const o = getProvider({ OPENAI_API_KEY: "sk-test", LLM_MODEL: "gpt-x" });
    expect(o.name).toBe("openai");
    expect(o.model).toBe("gpt-x");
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
