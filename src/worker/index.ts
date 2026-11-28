import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AppStatus } from "../shared/types";
import {
  ensureSeeded,
  getDraft,
  getEmail,
  getStats,
  listDrafts,
  listEmails,
  listInvoices,
  markRead,
  resetInbox,
  seedKeysInInbox,
  setDraftStatus,
  updateDraftContent,
} from "./db";
import type { Env } from "./env";
import { aiBudget, chooseEngine, ingestEmail, mapLimit, reprocessEmail } from "./ingest";
import { invoicesToCsv } from "./lib/csv";
import { formatZodError } from "./llm/json-schema";
import { parseRawEmail } from "./lib/parse-email";
import { sendEmail } from "./lib/send";
import { hitRateLimit, safeEqual } from "./lib/rate-limit";
import { buildSeedEmails } from "./seed/emails";

const app = new Hono<{ Bindings: Env }>().basePath("/api");

app.use(async (c, next) => {
  await ensureSeeded(c.env.DB);
  await next();
});

/**
 * Per-IP limit on everything that runs the agent (and so may spend Workers AI quota).
 * "ingest" covers inbound / paste / simulate / re-run; the demo reset is limited separately.
 */
const TEN_MIN = 10 * 60_000;
function rateLimit(bucket: string, limitFor: (env: Env) => number) {
  return createMiddleware<{ Bindings: Env }>(async (c, next) => {
    const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const limit = limitFor(c.env);
    const r = await hitRateLimit(c.env.DB, `${bucket}:${ip}`, limit, TEN_MIN);
    c.header("X-RateLimit-Limit", String(limit));
    c.header("X-RateLimit-Remaining", String(Math.max(0, limit - r.count)));
    if (!r.allowed) {
      c.header("Retry-After", String(r.retryAfterSec));
      return c.json({ error: `Rate limit: ${limit} requests per 10 minutes. Try again in ${Math.ceil(r.retryAfterSec / 60)} min.` }, 429);
    }
    await next();
  });
}
const ingestLimit = rateLimit("ingest", (env) => Number.parseInt(env.RATE_LIMIT_PER_10_MIN ?? "", 10) || 15);
const resetLimit = rateLimit("reset", () => 3);

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message }, 500);
});

const InboundBody = z.object({
  from: z.email(),
  fromName: z.string().max(200).optional(),
  to: z.string().max(320).optional(),
  subject: z.string().max(500).default("(no subject)"),
  text: z.string().min(1).max(100_000),
  receivedAt: z.iso.datetime().optional(),
});

const DraftPatch = z.object({
  subject: z.string().min(1).max(500).optional(),
  body: z.string().min(1).max(20_000).optional(),
});

// ── status & stats ───────────────────────────────────────────────────────────

app.get("/status", async (c) => {
  const engine = await chooseEngine(c.env);
  const budget = c.env.AI ? await aiBudget(c.env).status() : null;
  const status: AppStatus = {
    provider: engine.provider.name,
    model: engine.provider.model,
    demoMode: engine.provider.name === "demo",
    engineNote: engine.note,
    aiBudget: budget && {
      calls: budget.calls,
      callCap: budget.caps.calls,
      neurons: budget.neurons,
      neuronCap: budget.caps.neurons,
      tripped: budget.tripped,
    },
    resendEnabled: Boolean(c.env.RESEND_API_KEY),
    businessName: c.env.BUSINESS_NAME,
    seedPoolSize: buildSeedEmails().length,
  };
  return c.json(status);
});

app.get("/stats", async (c) => c.json(await getStats(c.env.DB)));

// ── emails ───────────────────────────────────────────────────────────────────

app.get("/emails", async (c) => c.json(await listEmails(c.env.DB)));

app.get("/emails/:id", async (c) => {
  const email = await getEmail(c.env.DB, c.req.param("id"));
  return email ? c.json(email) : c.json({ error: "Not found" }, 404);
});

app.patch("/emails/:id", async (c) => {
  const body = z.object({ read: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: formatZodError(body.error) }, 400);
  await markRead(c.env.DB, c.req.param("id"), body.data.read);
  return c.json({ ok: true });
});

app.post("/emails/:id/reprocess", ingestLimit, async (c) => {
  const email = await reprocessEmail(c.env, c.req.param("id"));
  return email ? c.json(email) : c.json({ error: "Not found" }, 404);
});

// ── ingestion ────────────────────────────────────────────────────────────────

/** JSON webhook: any system (Zapier, Postmark/SendGrid inbound, a script…) can POST emails here. */
app.post("/inbound", ingestLimit, async (c) => {
  if (c.env.INBOUND_SECRET && !(await safeEqual(c.req.header("x-inbound-secret") ?? "", c.env.INBOUND_SECRET))) {
    return c.json({ error: "Invalid or missing x-inbound-secret" }, 401);
  }
  const body = InboundBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: formatZodError(body.error) }, 400);
  const email = await ingestEmail(c.env, body.data, "webhook");
  return c.json(email, 201);
});

/** Paste a raw RFC 822 email (headers + body). */
app.post("/ingest/raw", ingestLimit, async (c) => {
  const body = z.object({ raw: z.string().min(10).max(200_000) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: formatZodError(body.error) }, 400);
  const parsed = await parseRawEmail(body.data.raw);
  if (!parsed.from) return c.json({ error: "Could not find a From: address in the pasted email" }, 400);
  if (!parsed.text) return c.json({ error: "The pasted email has no text body" }, 400);
  const email = await ingestEmail(c.env, { ...parsed, receivedAt: undefined }, "paste");
  return c.json(email, 201);
});

/** Drop a random seeded email into the inbox (prefers ones not delivered yet). */
app.post("/demo/simulate", ingestLimit, async (c) => {
  const pool = buildSeedEmails();
  const present = await seedKeysInInbox(c.env.DB);
  const fresh = pool.filter((e) => !present.has(e.key));
  const candidates = fresh.length ? fresh : pool;
  const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
  const email = await ingestEmail(c.env, { ...pick, receivedAt: undefined }, "simulated", { seedKey: pick.key });
  return c.json(email, 201);
});

/**
 * Clear the inbox and run the agent over the starter set of demo emails.
 * The starter inbox uses the free offline rules so one click can't burn the daily
 * AI quota; every *new* email (simulate, paste, webhook, Email Routing) and "Re-run"
 * goes through the AI engine.
 */
app.post("/demo/reset", resetLimit, async (c) => {
  await resetInbox(c.env.DB);
  const now = Date.now();
  const starters = buildSeedEmails().filter((e) => !e.holdBack);
  await mapLimit(starters, 4, (e) =>
    ingestEmail(c.env, { ...e, receivedAt: new Date(now - e.minutesAgo * 60_000).toISOString() }, "seed", {
      seedKey: e.key,
      forceDemo: "Starter inbox pre-processed with the offline demo rules to save the free AI quota. Click Re-run, or simulate a new email, to see the AI engine.",
    }),
  );
  return c.json({ ok: true, processed: starters.length });
});

// ── approval queue ───────────────────────────────────────────────────────────

app.get("/drafts", async (c) => {
  const status = c.req.query("status");
  const parsed = z.enum(["pending", "sent", "rejected"]).optional().safeParse(status || undefined);
  if (!parsed.success) return c.json({ error: "status must be pending, sent or rejected" }, 400);
  return c.json(await listDrafts(c.env.DB, parsed.data));
});

app.patch("/drafts/:id", async (c) => {
  const body = DraftPatch.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: formatZodError(body.error) }, 400);
  const draft = await getDraft(c.env.DB, c.req.param("id"));
  if (!draft) return c.json({ error: "Not found" }, 404);
  if (draft.status !== "pending") return c.json({ error: `Draft already ${draft.status}` }, 409);
  await updateDraftContent(c.env.DB, draft.id, body.data);
  return c.json(await getDraft(c.env.DB, draft.id));
});

app.post("/drafts/:id/approve", async (c) => {
  const body = DraftPatch.safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!body.success) return c.json({ error: formatZodError(body.error) }, 400);
  const draft = await getDraft(c.env.DB, c.req.param("id"));
  if (!draft) return c.json({ error: "Not found" }, 404);
  if (draft.status !== "pending") return c.json({ error: `Draft already ${draft.status}` }, 409);
  if (body.data.subject || body.data.body) await updateDraftContent(c.env.DB, draft.id, body.data);
  const final = (await getDraft(c.env.DB, draft.id))!;
  const result = await sendEmail(c.env, { to: final.toEmail, subject: final.subject, text: final.body });
  if (!result.ok) return c.json({ error: result.detail }, 502);
  await setDraftStatus(c.env.DB, draft.id, "sent", result.detail);
  return c.json(await getDraft(c.env.DB, draft.id));
});

app.post("/drafts/:id/reject", async (c) => {
  const draft = await getDraft(c.env.DB, c.req.param("id"));
  if (!draft) return c.json({ error: "Not found" }, 404);
  if (draft.status !== "pending") return c.json({ error: `Draft already ${draft.status}` }, 409);
  await setDraftStatus(c.env.DB, draft.id, "rejected", null);
  return c.json(await getDraft(c.env.DB, draft.id));
});

// ── invoices ─────────────────────────────────────────────────────────────────

app.get("/invoices", async (c) => c.json(await listInvoices(c.env.DB)));

app.get("/invoices.csv", async (c) => {
  const csv = invoicesToCsv(await listInvoices(c.env.DB));
  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="invoices-${new Date().toISOString().slice(0, 10)}.csv"`,
  });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

export default {
  fetch: app.fetch,

  /**
   * Cloudflare Email Workers entry point. Route an address (e.g. inbox@yourdomain.com)
   * to this Worker with Email Routing and every message is parsed and fed to the agent.
   */
  async email(message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext): Promise<void> {
    const parsed = await parseRawEmail(message.raw);
    await ingestEmail(
      env,
      {
        ...parsed,
        from: parsed.from || message.from,
        to: message.to,
        text: parsed.text || "(empty message)",
      },
      "email-worker",
    );
  },
} satisfies ExportedHandler<Env>;
