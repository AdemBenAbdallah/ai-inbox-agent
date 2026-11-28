import type { EmailDetail, EmailSource, InboundEmail } from "../shared/types";
import { runInboxAgent } from "./agent/run";
import type { AgentEmail } from "./agent/tools";
import { clearAgentOutput, d1OrderLookup, ensureSeeded, getEmail, getEmailRow, insertEmail, markFailed, newId, saveAgentRun } from "./db";
import type { Env } from "./env";
import { getProvider } from "./llm";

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

async function runAndSave(env: Env, email: AgentEmail): Promise<void> {
  try {
    const run = await runInboxAgent(email, {
      llm: getProvider(env),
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
  opts: { seedKey?: string } = {},
): Promise<EmailDetail> {
  await ensureSeeded(env.DB);
  const email: AgentEmail = { id: newId("em"), ...normalize(input, env) };
  await insertEmail(env.DB, { ...email, source, seedKey: opts.seedKey ?? null });
  await runAndSave(env, email);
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
