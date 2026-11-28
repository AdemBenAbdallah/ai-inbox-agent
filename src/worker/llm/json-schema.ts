import { z } from "zod";

/** Convert a Zod object schema into a plain JSON Schema object usable as tool parameters. */
export function toolJsonSchema(schema: z.ZodObject): { type: "object"; [k: string]: unknown } {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  return { ...rest, type: "object" };
}

/** Pretty error message from a ZodError, suitable for a tool_result the model can act on. */
export function formatZodError(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
}
