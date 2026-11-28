import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { toolJsonSchema } from "./json-schema";
import type { AgentLoopArgs, AgentLoopResult, GenerateObjectArgs, LLMProvider } from "./types";

// Fast, inexpensive current Claude model for high-volume inbox triage.
// Override with LLM_MODEL (e.g. claude-sonnet-5-5 or claude-opus-5-5) for harder inboxes.
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";

/**
 * Anthropic provider (official @anthropic-ai/sdk).
 * - generateObject → messages.parse() + zodOutputFormat (structured outputs, Zod-validated)
 * - runAgentLoop   → manual tool-use loop over messages.create(); we own the loop so every
 *   tool call can be validated, timed and recorded for the Agent panel, using the same
 *   executor as the OpenAI and demo providers.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic" as const;
  private client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string = DEFAULT_ANTHROPIC_MODEL,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }

  async generateObject<S extends z.ZodType>(args: GenerateObjectArgs<S>): Promise<z.infer<S>> {
    const response = await this.client.messages.parse({
      model: this.model,
      max_tokens: 8000,
      system: args.system,
      messages: [{ role: "user", content: args.prompt }],
      // Triage work is simple; low effort keeps latency and cost down.
      output_config: { effort: "low", format: zodOutputFormat(args.schema) },
    });
    if (response.stop_reason === "refusal") {
      throw new Error(`Model declined the ${args.name} request`);
    }
    if (response.stop_reason === "max_tokens") {
      throw new Error(`${args.name}: output truncated (max_tokens)`);
    }
    if (response.parsed_output == null) {
      throw new Error(`${args.name}: model returned no parseable output`);
    }
    // parse() already validated against the schema; re-parse so transforms/defaults apply.
    return args.schema.parse(response.parsed_output);
  }

  async runAgentLoop(args: AgentLoopArgs): Promise<AgentLoopResult> {
    const tools: Anthropic.Tool[] = args.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: toolJsonSchema(t.inputSchema),
    }));
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: args.prompt }];
    let finalText = "";

    for (let turn = 1; turn <= args.maxSteps; turn++) {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 16000,
        system: args.system,
        tools,
        messages,
        output_config: { effort: "low" },
      });

      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      if (text) finalText = text;

      if (response.stop_reason === "refusal") {
        return { finalText: finalText || "The model declined to process this email.", turns: turn, stopReason: "refusal" };
      }
      if (response.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: response.content });
        continue;
      }

      const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (toolUses.length === 0) {
        return { finalText, turns: turn, stopReason: response.stop_reason ?? "end_turn" };
      }
      if (response.stop_reason === "max_tokens") {
        // A tool_use cut off at max_tokens may carry truncated input — never run it.
        throw new Error("Agent turn truncated at max_tokens");
      }

      // Keep the full assistant content (including thinking blocks) in history.
      messages.push({ role: "assistant", content: response.content });

      // Run every requested tool, then return all results in ONE user message.
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const use of toolUses) {
        const { output, isError } = await args.executeTool({ id: use.id, name: use.name, input: use.input });
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: JSON.stringify(output),
          ...(isError ? { is_error: true } : {}),
        });
      }
      messages.push({ role: "user", content: results });
    }

    return { finalText: finalText || "Stopped after reaching the step limit.", turns: args.maxSteps, stopReason: "max_steps" };
  }
}
