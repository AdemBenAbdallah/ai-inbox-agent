import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { toolJsonSchema } from "./json-schema";
import type { AgentLoopArgs, AgentLoopResult, GenerateObjectArgs, LLMProvider } from "./types";

export const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";

/** OpenAI provider (official `openai` SDK, Chat Completions + function calling). */
export class OpenAIProvider implements LLMProvider {
  readonly name = "openai" as const;
  private client: OpenAI;

  constructor(
    apiKey: string,
    readonly model: string = DEFAULT_OPENAI_MODEL,
  ) {
    this.client = new OpenAI({ apiKey, maxRetries: 2 });
  }

  async generateObject<S extends z.ZodType>(args: GenerateObjectArgs<S>): Promise<z.infer<S>> {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: "system", content: args.system },
        { role: "user", content: args.prompt },
      ],
      response_format: zodResponseFormat(args.schema, args.name),
    });
    const choice = completion.choices[0];
    if (!choice?.message.content) {
      throw new Error(`${args.name}: model returned no content${choice?.message.refusal ? ` (refusal: ${choice.message.refusal})` : ""}`);
    }
    return args.schema.parse(JSON.parse(choice.message.content));
  }

  async runAgentLoop(args: AgentLoopArgs): Promise<AgentLoopResult> {
    const tools: OpenAI.Chat.ChatCompletionTool[] = args.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: toolJsonSchema(t.inputSchema) },
    }));
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: args.system },
      { role: "user", content: args.prompt },
    ];
    let finalText = "";

    for (let turn = 1; turn <= args.maxSteps; turn++) {
      const completion = await this.client.chat.completions.create({ model: this.model, messages, tools });
      const message = completion.choices[0]?.message;
      if (!message) throw new Error("OpenAI returned no choices");
      if (message.content) finalText = message.content.trim();

      const calls = (message.tool_calls ?? []).filter((c) => c.type === "function");
      if (calls.length === 0) {
        return { finalText, turns: turn, stopReason: completion.choices[0]?.finish_reason ?? "stop" };
      }

      messages.push(message);
      for (const call of calls) {
        let input: unknown;
        try {
          input = JSON.parse(call.function.arguments || "{}");
        } catch {
          input = { __invalid_json: call.function.arguments };
        }
        const { output, isError } = await args.executeTool({ id: call.id, name: call.function.name, input });
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(isError ? { error: output } : output),
        });
      }
    }

    return { finalText: finalText || "Stopped after reaching the step limit.", turns: args.maxSteps, stopReason: "max_steps" };
  }
}
