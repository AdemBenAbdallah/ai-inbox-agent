import { z } from "zod";
import { estimateNeurons } from "./budget";
import { formatZodError, toolJsonSchema } from "./json-schema";
import type { AgentLoopArgs, AgentLoopResult, GenerateObjectArgs, LLMProvider } from "./types";

// Free-tier friendly default: function calling + JSON-schema output, and the lowest
// Neuron cost per token of the tool-capable models (5,500 in / 36,400 out per 1M).
export const DEFAULT_WORKERS_AI_MODEL = "@cf/zai-org/glm-4.7-flash";

/** The slice of the `AI` binding this provider needs (lets tests pass a fake). */
export interface AiRunner {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

/** The slice of AiBudget this provider needs. */
export interface BudgetGate {
  reserve(): Promise<boolean>;
  addNeurons(n: number): Promise<void>;
  trip(reason: string): Promise<void>;
}

export class WorkersAIUnavailableError extends Error {}
export class InvalidModelOutputError extends Error {}

interface NormalizedToolCall {
  id: string;
  name: string;
  arguments: unknown;
}
interface ChatResult {
  content: string | null;
  toolCalls: NormalizedToolCall[];
}
type ChatMessage = Record<string, unknown>;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Accept both the OpenAI-compatible shape and the legacy Workers AI `{ response, tool_calls }` shape. */
export function normalizeAiResponse(raw: unknown): ChatResult & { usage: { prompt_tokens?: number; completion_tokens?: number } } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const usage = (r.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  const choices = r.choices as { message?: { content?: unknown; tool_calls?: unknown[] } }[] | undefined;
  if (Array.isArray(choices)) {
    const m = choices[0]?.message ?? {};
    const toolCalls = (m.tool_calls ?? []).map((tc, i) => {
      const t = tc as { id?: string; function?: { name?: string; arguments?: unknown } };
      return { id: t.id || `call_${i}`, name: t.function?.name ?? "", arguments: t.function?.arguments };
    });
    const content = typeof m.content === "string" ? m.content : m.content == null ? null : JSON.stringify(m.content);
    return { content, toolCalls, usage };
  }
  const toolCalls = ((r.tool_calls as unknown[]) ?? []).map((tc, i) => {
    const t = tc as { id?: string; name?: string; arguments?: unknown };
    return { id: t.id || `call_${i}`, name: t.name ?? "", arguments: t.arguments };
  });
  const content = typeof r.response === "string" ? r.response : r.response == null ? null : JSON.stringify(r.response);
  return { content, toolCalls, usage };
}

/** Pull a JSON value out of model text (handles ```json fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error("no JSON object found");
  }
}

function parseArgs(raw: unknown): unknown {
  if (typeof raw !== "string") return raw ?? {};
  return raw.trim() ? JSON.parse(raw) : {};
}

/**
 * Cloudflare Workers AI provider (the `AI` binding — free daily allocation).
 * Every call is gated by the daily budget; any Workers AI error trips the budget so
 * the app falls back to the demo rules for the rest of the day.
 */
export class WorkersAIProvider implements LLMProvider {
  readonly name = "workers-ai" as const;

  constructor(
    private ai: AiRunner,
    readonly model: string,
    private budget: BudgetGate,
  ) {}

  private async chat(body: Record<string, unknown>): Promise<ChatResult> {
    if (!(await this.budget.reserve())) {
      throw new WorkersAIUnavailableError("Daily Workers AI budget reached");
    }
    let raw: unknown;
    try {
      raw = await this.ai.run(this.model, {
        ...body,
        temperature: 0.2,
        max_completion_tokens: 2048,
        // Reasoning tokens cost Neurons and add latency; triage doesn't need them.
        chat_template_kwargs: { enable_thinking: false },
      });
    } catch (err) {
      const message = errMsg(err);
      await this.budget.trip(message);
      throw new WorkersAIUnavailableError(`Workers AI error: ${message}`);
    }
    const res = normalizeAiResponse(raw);
    const fallbackUsage = { prompt_tokens: Math.ceil(JSON.stringify(body).length / 3), completion_tokens: Math.ceil(JSON.stringify(raw).length / 3) };
    await this.budget.addNeurons(estimateNeurons(this.model, res.usage.prompt_tokens ? res.usage : fallbackUsage));
    return res;
  }

  async generateObject<S extends z.ZodType>(args: GenerateObjectArgs<S>): Promise<z.infer<S>> {
    const { $schema: _ignored, ...schema } = z.toJSONSchema(args.schema, { io: "output" }) as Record<string, unknown>;
    const messages: ChatMessage[] = [
      { role: "system", content: `${args.system}\n\nRespond with a single JSON object that matches the provided schema. No prose.` },
      { role: "user", content: args.prompt },
    ];
    let problem = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await this.chat({
        messages,
        response_format: { type: "json_schema", json_schema: { name: args.name, schema, strict: true } },
      });
      try {
        const parsed = args.schema.safeParse(extractJson(res.content ?? ""));
        if (parsed.success) return parsed.data;
        problem = formatZodError(parsed.error);
      } catch (err) {
        problem = errMsg(err);
      }
      messages.push(
        { role: "assistant", content: res.content ?? "" },
        { role: "user", content: `That JSON was invalid (${problem}). Reply with the corrected JSON object only.` },
      );
    }
    throw new InvalidModelOutputError(`${args.name}: invalid JSON from the model twice (${problem})`);
  }

  async runAgentLoop(args: AgentLoopArgs): Promise<AgentLoopResult> {
    const tools = args.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: toolJsonSchema(t.inputSchema) },
    }));
    const messages: ChatMessage[] = [
      { role: "system", content: args.system },
      { role: "user", content: args.prompt },
    ];
    let finalText = "";
    let retriesLeft = 1;

    for (let turn = 1; turn <= args.maxSteps; turn++) {
      const res = await this.chat({ messages, tools, tool_choice: "auto" });
      if (res.content?.trim()) finalText = res.content.trim();
      if (res.toolCalls.length === 0) return { finalText, turns: turn, stopReason: "end_turn" };

      // Validate every call with Zod before running anything.
      const problems: string[] = [];
      const calls = res.toolCalls.map((c) => {
        const tool = args.tools.find((t) => t.name === c.name);
        let input: unknown = null;
        let error: string | null = null;
        try {
          input = parseArgs(c.arguments);
        } catch {
          error = "arguments are not valid JSON";
        }
        if (!error && !tool) error = `unknown tool "${c.name}"`;
        if (!error && tool) {
          const parsed = tool.inputSchema.safeParse(input);
          if (!parsed.success) error = formatZodError(parsed.error);
        }
        if (error) problems.push(`${c.name || "?"}: ${error}`);
        return { ...c, input, error };
      });

      messages.push({
        role: "assistant",
        content: res.content ?? "",
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: typeof c.arguments === "string" ? c.arguments : JSON.stringify(c.input ?? {}) },
        })),
      });

      if (problems.length > 0) {
        if (retriesLeft-- <= 0) {
          throw new InvalidModelOutputError(`invalid tool calls after one retry (${problems.join("; ")})`);
        }
        for (const c of calls) {
          messages.push({
            role: "tool",
            tool_call_id: c.id,
            content: JSON.stringify(
              c.error ? { error: `Invalid call: ${c.error}. Fix the arguments and call again.` } : { error: "Not executed because another call in this turn was invalid." },
            ),
          });
        }
        continue;
      }

      for (const c of calls) {
        const { output, isError } = await args.executeTool({ id: c.id, name: c.name, input: c.input });
        messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(isError ? { error: output } : output) });
      }
    }
    return { finalText: finalText || "Stopped after reaching the step limit.", turns: args.maxSteps, stopReason: "max_steps" };
  }
}
