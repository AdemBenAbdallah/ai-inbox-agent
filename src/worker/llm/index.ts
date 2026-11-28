import { AnthropicProvider } from "./anthropic";
import { DemoProvider } from "./demo";
import { OpenAIProvider } from "./openai";
import type { LLMEnv, LLMProvider } from "./types";

export type { LLMProvider } from "./types";

/** Pick the provider from env: Anthropic → OpenAI → offline demo rules. */
export function getProvider(env: LLMEnv): LLMProvider {
  const model = env.LLM_MODEL?.trim() || undefined;
  if (env.ANTHROPIC_API_KEY?.trim()) return new AnthropicProvider(env.ANTHROPIC_API_KEY.trim(), model);
  if (env.OPENAI_API_KEY?.trim()) return new OpenAIProvider(env.OPENAI_API_KEY.trim(), model);
  return new DemoProvider();
}
