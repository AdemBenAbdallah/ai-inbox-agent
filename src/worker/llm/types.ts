import type { z } from "zod";
import type { ProviderName } from "../../shared/types";

/**
 * Structured-output request. Every provider returns the same Zod-validated shape.
 * `name` identifies the task (e.g. "classify_email") — the demo provider uses it to
 * pick a rule-based handler, and `context` carries the raw inputs those rules need.
 */
export interface GenerateObjectArgs<S extends z.ZodType> {
  name: string;
  description: string;
  schema: S;
  system: string;
  prompt: string;
  context?: unknown;
}

/** A tool the agent may call. Input is validated with `inputSchema` before execution. */
export interface AgentToolDef {
  name: string;
  description: string;
  inputSchema: z.ZodObject;
}

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolExecution {
  /** JSON-serialisable result returned to the model. */
  output: unknown;
  isError: boolean;
}

export interface AgentLoopArgs {
  system: string;
  prompt: string;
  tools: AgentToolDef[];
  maxSteps: number;
  executeTool: (call: ToolCall) => Promise<ToolExecution>;
  /** Raw inputs for the demo planner (real providers ignore it). */
  context?: unknown;
}

export interface AgentLoopResult {
  /** The agent's final natural-language wrap-up. */
  finalText: string;
  /** Number of model turns (or planner turns in demo mode). */
  turns: number;
  stopReason: string;
}

export interface LLMProvider {
  readonly name: ProviderName;
  readonly model: string;
  generateObject<S extends z.ZodType>(args: GenerateObjectArgs<S>): Promise<z.infer<S>>;
  runAgentLoop(args: AgentLoopArgs): Promise<AgentLoopResult>;
}

export interface LLMEnv {
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  LLM_MODEL?: string;
}
