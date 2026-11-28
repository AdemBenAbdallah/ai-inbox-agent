import type { BudgetStatus } from "./budget";
import { AnthropicProvider } from "./anthropic";
import { DemoProvider } from "./demo";
import { OpenAIProvider } from "./openai";
import type { LLMEnv, LLMProvider } from "./types";
import { DEFAULT_WORKERS_AI_MODEL, WorkersAIProvider, type AiRunner, type BudgetGate } from "./workers-ai";

export type { LLMProvider } from "./types";

export interface ProviderEnv extends LLMEnv {
  WORKERS_AI_MODEL?: string;
}

export interface ProviderChoice {
  provider: LLMProvider;
  /** Why we are not on the preferred engine (e.g. the daily AI cap was hit). */
  note: string | null;
}

export interface WorkersAIDeps {
  ai: AiRunner;
  budget: BudgetGate & { status(): Promise<BudgetStatus> };
}

/**
 * Provider order: ANTHROPIC_API_KEY → OPENAI_API_KEY → Workers AI (if the `AI`
 * binding exists and today's free budget isn't used up) → offline demo rules.
 */
export async function selectProvider(env: ProviderEnv, workersAI?: WorkersAIDeps | null): Promise<ProviderChoice> {
  const model = env.LLM_MODEL?.trim() || undefined;
  if (env.ANTHROPIC_API_KEY?.trim()) return { provider: new AnthropicProvider(env.ANTHROPIC_API_KEY.trim(), model), note: null };
  if (env.OPENAI_API_KEY?.trim()) return { provider: new OpenAIProvider(env.OPENAI_API_KEY.trim(), model), note: null };
  if (workersAI) {
    const status = await workersAI.budget.status();
    if (status.available) {
      const aiModel = env.WORKERS_AI_MODEL?.trim() || DEFAULT_WORKERS_AI_MODEL;
      return { provider: new WorkersAIProvider(workersAI.ai, aiModel, workersAI.budget), note: null };
    }
    return { provider: new DemoProvider(), note: `${status.reason} — demo rules until 00:00 UTC.` };
  }
  return { provider: new DemoProvider(), note: null };
}
