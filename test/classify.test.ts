import { describe, expect, it } from "vitest";
import { ClassificationSchema } from "../src/worker/agent/schemas";
import { classifyByRules, findOrderNumbers } from "../src/worker/agent/rules";
import { DemoProvider } from "../src/worker/llm/demo";
import { seed, seedEmails, toAgentEmail } from "./helpers";

const llm = new DemoProvider();
const classify = (key: string) =>
  llm.generateObject({
    name: "classify_email",
    description: "",
    schema: ClassificationSchema,
    system: "",
    prompt: "",
    context: { email: toAgentEmail(seed(key)) },
  });

describe("demo classifier", () => {
  it("has ~20 varied seed emails covering every category", () => {
    expect(seedEmails.length).toBeGreaterThanOrEqual(18);
    expect(new Set(seedEmails.map((e) => e.expected)).size).toBe(6);
  });

  it.each(seedEmails.map((e) => [e.key, e.expected] as const))("labels %s as %s", async (key, expected) => {
    const result = await classify(key);
    expect(result.category).toBe(expected);
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it("detects an angry customer and marks it urgent", async () => {
    const r = await classify("where-is-my-order");
    expect(r.sentiment).toBe("angry");
    expect(r.urgency).toBe("urgent");
    expect(r.order_numbers).toEqual(["OT-10418"]);
  });

  it("keeps a polite complaint negative but not angry", async () => {
    const r = await classify("broken-mugs");
    expect(r.sentiment).toBe("negative");
    expect(r.urgency).toBe("high");
  });

  it("does not mistake phishing about 'payment accounts' for an invoice", () => {
    const r = classifyByRules(toAgentEmail(seed("spam-phishing")));
    expect(r.category).toBe("spam");
    expect(r.urgency).toBe("low");
  });

  it("extracts and de-duplicates order numbers", () => {
    expect(findOrderNumbers("re ot-10412 and OT-10412, also OT-10458")).toEqual(["OT-10412", "OT-10458"]);
  });

  it("falls back to support with low confidence when there are no signals", () => {
    const r = classifyByRules({ fromName: "A", fromEmail: "a@b.example", subject: "hello", bodyText: "hi" });
    expect(r.category).toBe("support");
    expect(r.confidence).toBeLessThan(0.5);
  });
});
