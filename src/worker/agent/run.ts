import type { AgentStep, ProviderName } from "../../shared/types";
import { formatZodError } from "../llm/json-schema";
import type { LLMProvider, ToolCall, ToolExecution } from "../llm/types";
import { agentSystemPrompt, emailPrompt } from "./prompts";
import { AGENT_TOOLS, ToolError, type AgentEmail, type AgentState, type OrderLookup, type ToolContext } from "./tools";

export interface AgentDeps {
  llm: LLMProvider;
  /** Used for this email if `llm` errors or returns unusable output (e.g. invalid tool calls twice). */
  fallback?: LLMProvider;
  /** Pre-set note when `llm` is already the fallback (e.g. daily AI cap reached). */
  fallbackNote?: string | null;
  orders: OrderLookup;
  businessName: string;
  maxSteps?: number;
}

export interface AgentRunResult extends AgentState {
  steps: AgentStep[];
  summary: string;
  turns: number;
  stopReason: string;
  durationMs: number;
  provider: ProviderName;
  model: string;
  fallbackReason: string | null;
}

/**
 * Run the inbox agent on one email.
 * The provider drives the loop (real tool calling for Anthropic/OpenAI, a rule-based
 * planner in demo mode); every tool call goes through `executeTool` below, which
 * validates input with Zod, runs the tool, and records a step for the Agent panel.
 */
export async function runInboxAgent(email: AgentEmail, deps: AgentDeps): Promise<AgentRunResult> {
  const started = Date.now();
  try {
    const attempt = await attemptRun(email, deps, deps.llm);
    if (!attempt.classification && deps.fallback && deps.llm.name !== "demo") {
      throw new Error("the model finished without calling classify_email");
    }
    return { ...attempt, durationMs: Date.now() - started, fallbackReason: deps.fallbackNote ?? null };
  } catch (err) {
    if (!deps.fallback || deps.llm.name === "demo") throw err;
    const reason = `${deps.llm.name} (${deps.llm.model}) failed: ${err instanceof Error ? err.message : String(err)} — demo rules handled this email.`;
    console.warn(JSON.stringify({ event: "agent_fallback", emailId: email.id, reason }));
    const attempt = await attemptRun(email, deps, deps.fallback);
    return { ...attempt, durationMs: Date.now() - started, fallbackReason: reason.slice(0, 600) };
  }
}

async function attemptRun(
  email: AgentEmail,
  deps: AgentDeps,
  llm: LLMProvider,
): Promise<Omit<AgentRunResult, "durationMs" | "fallbackReason">> {
  const state: AgentState = { classification: null, invoice: null, orders: [], draft: null, escalation: null };
  const ctx: ToolContext = { email, llm, orders: deps.orders, businessName: deps.businessName, state };
  const steps: AgentStep[] = [];

  const executeTool = async (call: ToolCall): Promise<ToolExecution> => {
    const t0 = Date.now();
    const tool = AGENT_TOOLS.find((t) => t.name === call.name);
    const why =
      call.input && typeof call.input === "object" && "why" in call.input && typeof call.input.why === "string"
        ? call.input.why
        : "";
    const record = (output: unknown, isError: boolean): ToolExecution => {
      steps.push({ index: steps.length, tool: call.name, why, input: call.input, output, isError, durationMs: Date.now() - t0 });
      return { output, isError };
    };

    if (!tool) return record({ error: `Unknown tool ${call.name}` }, true);
    const parsed = tool.inputSchema.safeParse(call.input);
    if (!parsed.success) return record({ error: `Invalid input: ${formatZodError(parsed.error)}` }, true);
    try {
      return record(await tool.run(parsed.data, ctx), false);
    } catch (err) {
      if (err instanceof ToolError) return record({ error: err.message }, true);
      throw err; // provider/API failures abort the run
    }
  };

  const loop = await llm.runAgentLoop({
    system: agentSystemPrompt(deps.businessName),
    prompt: emailPrompt(email),
    tools: AGENT_TOOLS,
    maxSteps: deps.maxSteps ?? 8,
    executeTool,
    context: { email, businessName: deps.businessName },
  });

  return {
    ...state,
    steps,
    summary: loop.finalText,
    turns: loop.turns,
    stopReason: loop.stopReason,
    provider: llm.name,
    model: llm.model,
  };
}
