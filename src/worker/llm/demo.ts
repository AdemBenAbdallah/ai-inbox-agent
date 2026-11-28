import type { z } from "zod";
import type { Category, Order } from "../../shared/types";
import { runDemoPlanner } from "../agent/demo-planner";
import { classifyByRules, draftByRules, extractInvoiceByRules, type EmailLike } from "../agent/rules";
import type { Tone } from "../agent/schemas";
import type { AgentLoopArgs, AgentLoopResult, GenerateObjectArgs, LLMProvider } from "./types";

type Handler = (context: unknown) => unknown;

/** Rule-based "models" keyed by generateObject task name. */
const HANDLERS: Record<string, Handler> = {
  classify_email: (ctx) => classifyByRules((ctx as { email: EmailLike }).email),
  extract_invoice: (ctx) => extractInvoiceByRules((ctx as { email: EmailLike }).email),
  draft_reply: (ctx) => {
    const c = ctx as {
      email: EmailLike;
      category: Category;
      tone: Tone;
      order: Order | null;
      verificationNeeded?: boolean;
      keyPoints: string[];
      businessName: string;
    };
    return draftByRules({ ...c });
  },
};

/**
 * Offline provider: deterministic keyword/regex rules instead of an LLM.
 * Output still goes through the same Zod schema as the real providers.
 */
export class DemoProvider implements LLMProvider {
  readonly name = "demo" as const;
  readonly model = "rules-v1";

  async generateObject<S extends z.ZodType>(args: GenerateObjectArgs<S>): Promise<z.infer<S>> {
    const handler = HANDLERS[args.name];
    if (!handler) throw new Error(`Demo provider has no rule-based handler for "${args.name}"`);
    return args.schema.parse(handler(args.context));
  }

  runAgentLoop(args: AgentLoopArgs): Promise<AgentLoopResult> {
    return runDemoPlanner(args);
  }
}
