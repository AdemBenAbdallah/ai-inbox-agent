import type { AgentStep, ProviderName } from "../../shared/types";
import { formatZodError } from "../llm/json-schema";
import type { LLMProvider, ToolCall, ToolExecution } from "../llm/types";
import { agentSystemPrompt, emailPrompt } from "./prompts";
import { AGENT_TOOLS, ToolError, type AgentEmail, type AgentState, type OrderLookup, type ToolContext } from "./tools";

export interface AgentDeps {
  llm: LLMProvider;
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
}

/**
 * Run the inbox agent on one email.
 * The provider drives the loop (real tool calling for Anthropic/OpenAI, a rule-based
 * planner in demo mode); every tool call goes through `executeTool` below, which
 * validates input with Zod, runs the tool, and records a step for the Agent panel.
 */
export async function runInboxAgent(email: AgentEmail, deps: AgentDeps): Promise<AgentRunResult> {
  const started = Date.now();
  const state: AgentState = { classification: null, invoice: null, orders: [], draft: null, escalation: null };
  const ctx: ToolContext = { email, llm: deps.llm, orders: deps.orders, businessName: deps.businessName, state };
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

  const loop = await deps.llm.runAgentLoop({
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
    durationMs: Date.now() - started,
    provider: deps.llm.name,
    model: deps.llm.model,
  };
}
