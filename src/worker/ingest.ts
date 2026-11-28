import type { EmailDetail, EmailSource, InboundEmail } from "../shared/types";
import { runInboxAgent } from "./agent/run";
import type { AgentEmail } from "./agent/tools";
import { clearAgentOutput, d1OrderLookup, ensureSeeded, getEmail, getEmailRow, insertEmail, markFailed, newId, saveAgentRun } from "./db";
import type { Env } from "./env";
import { selectProvider, type ProviderChoice } from "./llm";
import { AiBudget, parseCaps } from "./llm/budget";
import { DemoProvider } from "./llm/demo";
import type { AiRunner } from "./llm/workers-ai";

export interface RunOptions {
  /** Skip AI and use the offline demo rules (used to pre-fill the starter inbox for free). */
  forceDemo?: string;
}

export function aiBudget(env: Env): AiBudget {
  return new AiBudget(env.DB, parseCaps(env));
}

/** Adapt the typed `AI` binding to the provider's model-agnostic runner interface. */
function aiRunner(ai: Ai): AiRunner {
  return { run: (model, inputs) => ai.run(model as keyof AiModels, inputs as AiModels[keyof AiModels]["inputs"]) };
}

export async function chooseEngine(env: Env, opts: RunOptions = {}): Promise<ProviderChoice> {
  if (opts.forceDemo) return { provider: new DemoProvider(), note: opts.forceDemo };
  return selectProvider(env, env.AI ? { ai: aiRunner(env.AI), budget: aiBudget(env) } : null);
}

const MAX_BODY = 20_000;

function normalize(input: InboundEmail, env: Env): Omit<AgentEmail, "id"> {
  const fromEmail = input.from.trim().toLowerCase();
  return {
    fromEmail,
    fromName: input.fromName?.trim() || fromEmail.split("@")[0] || fromEmail,
    toEmail: input.to?.trim() || env.SUPPORT_ADDRESS,
    subject: input.subject.trim() || "(no subject)",
    bodyText: input.text.slice(0, MAX_BODY),
    receivedAt: input.receivedAt ?? new Date().toISOString(),
  };
}

async function runAndSave(env: Env, email: AgentEmail, opts: RunOptions = {}): Promise<void> {
  try {
    const engine = await chooseEngine(env, opts);
    const run = await runInboxAgent(email, {
      llm: engine.provider,
      fallback: new DemoProvider(),
      fallbackNote: engine.note,
      orders: d1OrderLookup(env.DB),
      businessName: env.BUSINESS_NAME,
    });
    await saveAgentRun(env.DB, email, run);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`agent run failed for ${email.id}:`, message);
    await markFailed(env.DB, email.id, message);
  }
}

/** Store an incoming email and run the agent on it. Used by every ingestion path. */
export async function ingestEmail(
  env: Env,
  input: InboundEmail,
  source: EmailSource,
  opts: { seedKey?: string } & RunOptions = {},
): Promise<EmailDetail> {
  await ensureSeeded(env.DB);
  const email: AgentEmail = { id: newId("em"), ...normalize(input, env) };
  await insertEmail(env.DB, { ...email, source, seedKey: opts.seedKey ?? null });
  await runAndSave(env, email, opts);
  return (await getEmail(env.DB, email.id))!;
}

/** Re-run the agent on an existing email (e.g. after adding an API key). */
export async function reprocessEmail(env: Env, id: string): Promise<EmailDetail | null> {
  await ensureSeeded(env.DB);
  const row = await getEmailRow(env.DB, id);
  if (!row) return null;
  await clearAgentOutput(env.DB, id);
  await runAndSave(env, {
    id,
    fromEmail: row.from_email,
    fromName: row.from_name,
    toEmail: row.to_email,
    subject: row.subject,
    bodyText: row.body_text,
    receivedAt: row.received_at,
  });
  return getEmail(env.DB, id);
}

/** Run async tasks with bounded concurrency (keeps LLM rate limits happy). */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}
