# AI Inbox Agent: sorts emails, extracts invoices, drafts replies

An AI agent that works through a small online shop's shared inbox. It labels every email, reads supplier invoices into a table, looks up the customer's order, drafts a reply in a matching tone and flags angry customers for a human. **Nothing is sent until a person approves it.**

**Live demo:** https://olive-thread-inbox-agent-demo.permis.workers.dev. It runs on Cloudflare Workers AI's free tier. Click **Simulate incoming** to watch the real model work (about 15–30 s per email).

> **Demo data:** the client, *Olive & Thread* (a linen and homeware shop), and all of its customers, suppliers, orders and invoices are made up. Email addresses use the reserved `.example` domain.

---

## The problem

Olive & Thread is a small e-commerce business that gets 40–80 emails a day on one shared address. The emails are all mixed together:

- customer complaints that quote an order number ("my mugs arrived broken, OT-10427"),
- wholesale and stockist enquiries that could be worth thousands,
- supplier invoices pasted into the email body,
- newsletters, SEO spam and phishing.

The owner spends 1–2 hours a day just sorting: finding the order in the admin panel, copying invoice totals into a spreadsheet and writing the same kinds of replies again and again. Urgent emails, like a customer threatening a chargeback, end up under newsletters.

## What it does

| | |
|---|---|
| **Inbox (3 panes)** | A Gmail-style list with AI labels, urgency and escalation flags. The email view sits in the middle, and the **Agent panel** shows every tool the agent called, the input it used, what came back, and a one-line reason for each step. |
| **Agent pipeline** | A tool-calling agent loop with 5 tools: `classify_email`, `extract_invoice`, `lookup_order`, `draft_reply` and `escalate`. |
| **Human-in-the-loop** | Drafted replies wait in an **Approve & send** queue. You can edit, approve (sent through Resend, or logged if Resend isn't configured) or reject them. |
| **Invoices** | A table of every extracted invoice (vendor, number, amount, currency, due date, line items), validated with Zod. Invoices due within 7 days and overdue ones are highlighted. **CSV export.** |
| **Ingestion** | Four ways in: a **Simulate incoming email** button, a **paste raw email** form, a **`POST /api/inbound`** JSON webhook, and a **Cloudflare Email Workers** `email()` handler for a real address. |
| **Dashboard** | Emails processed, estimated time saved, counts by category, drafts awaiting approval, escalations and tool-call counts. |
| **Privacy guard** | Order details are only ever shared with the email address that placed the order. If someone quotes another customer's order number, the reply asks them to verify who they are. |
| **Free AI engine** | With no paid key, the agent runs on **Cloudflare Workers AI** (`@cf/zai-org/glm-4.7-flash`, free daily allocation), using real tool calling and JSON-schema outputs. |
| **Cost guard** | A daily call cap and a neuron budget are tracked in D1, and there's a per-IP rate limit. Past the budget, or after any Workers AI error, the app switches to the demo planner until 00:00 UTC, so it can't run up a bill. |
| **Works offline** | A deterministic **demo planner** calls the *same tools* using keyword and regex rules, so the whole app also runs with no AI at all. |

## How it works

```mermaid
flowchart LR
    subgraph Ingestion
      A1[Simulate button] --> I
      A2[Paste raw email<br/>postal-mime] --> I
      A3["POST /api/inbound<br/>(JSON webhook)"] --> I
      A4["Cloudflare Email Routing<br/>→ email() handler"] --> I
    end

    I[ingestEmail<br/>store in D1] --> L

    subgraph Agent["Agent loop (Worker)"]
      L{{LLM provider<br/>Anthropic · OpenAI · Workers AI · Demo planner}}
      L -- tool call --> X[executeTool<br/>Zod-validate input · run · record step]
      X -- tool result --> L
      X --> T1[classify_email]
      X --> T2[extract_invoice]
      X --> T3[lookup_order]
      X --> T4[draft_reply]
      X --> T5[escalate]
      T1 & T2 & T4 -. generateObject&#40;schema&#41; .-> S[(Structured output<br/>Zod-validated)]
      T3 --> O[(D1 orders)]
    end

    L -. invalid tool calls twice / AI error / budget used up .-> F[Demo planner<br/>fallback for this email]
    F --> P
    L --> P[saveAgentRun<br/>steps · invoice · draft · flags]
    B[(D1 ai_usage<br/>daily calls + neurons)] -. gate .- L
    P --> UI[React UI<br/>Inbox · Agent panel · Approvals · Invoices · Dashboard]
    UI -- Approve & send --> R[Resend API<br/>or console log]
```

**A run, step by step:**

1. The email is stored in D1 (`status = processing`).
2. `runInboxAgent()` hands the model a system prompt (the shop's procedure and policies), the email, and the 5 tool definitions, which are generated from Zod schemas.
3. The provider runs the loop. **Anthropic:** `messages.create` with `tools`, run until no `tool_use` blocks remain. **OpenAI:** Chat Completions function calling. **Workers AI:** OpenAI-compatible `tools` through the `AI` binding; every tool call is checked with Zod before it runs, invalid calls get one retry with the error sent back, and a second failure hands that email to the demo planner. **Demo:** a rule-based planner.
4. Every tool call goes through a single `executeTool()`. It validates the input against the tool's Zod schema, runs the tool, times it and records a step (including the model's `why`) for the Agent panel. Bad input, unknown tools and policy violations (for example, drafting a reply to spam) come back as `is_error` results the model can recover from.
5. The "specialist" tools (`classify_email`, `extract_invoice`, `draft_reply`) call a shared **`generateObject(schema)`** helper. Each provider returns the same Zod-typed shape: Anthropic uses structured outputs through `messages.parse` + `zodOutputFormat`, OpenAI uses `response_format` with `zodResponseFormat`, and the demo provider uses rules. Extracted invoices then go through a stricter business-rule schema: ISO currency, real `YYYY-MM-DD` dates, positive total, and line items that don't add up to more than the total.
6. Everything the run produced (steps, labels, invoice, draft, escalation) is saved in one D1 batch.

### Provider selection (`src/worker/llm/`)

| Env | Provider | Default model |
|---|---|---|
| `ANTHROPIC_API_KEY` set | Anthropic (`@anthropic-ai/sdk`) | `claude-haiku-5-5`: fast and inexpensive for high-volume triage, run at `effort: "low"` |
| else `OPENAI_API_KEY` set | OpenAI (`openai`) | `gpt-4.1-mini` |
| else `AI` binding present and today's budget not used up | Cloudflare Workers AI (free allocation) | `@cf/zai-org/glm-4.7-flash` (set with `WORKERS_AI_MODEL`) |
| otherwise | Demo: deterministic rules plus the planner | `rules-v1` |

Set `LLM_MODEL` to change the Anthropic/OpenAI model, for example `claude-sonnet-5-5` or `claude-opus-5-5` for harder inboxes. The Agent panel labels the engine that handled each email (**Workers AI (free)** or **Demo rules**), and adds an *Engine note* when it fell back and why.

### Free AI engine and cost guard

GLM-4.7-Flash was picked because it supports function calling and JSON-schema output, and it's the cheapest tool-capable Workers AI model (5,500 input / 36,400 output neurons per million tokens). Reasoning is switched off (`enable_thinking: false`) to save neurons and time.

Measured on the live deployment, per processed email:

| Email | Model calls | Neurons |
|---|---|---|
| Supplier invoice (classify → extract) | 5 | ≈ 49 |
| Customer complaint (classify → lookup → draft) | 6 | ≈ 66 |
| Wholesale lead (classify → draft) | 5 | ≈ 51 |

How it stays free:

- **Neuron budget:** `AI_DAILY_NEURON_BUDGET` = **2,500/day** in production (about 45 emails) and **500** under `pnpm dev`. The 10,000 free neurons/day are shared by every Workers AI app on the account, so this app only claims a slice. Neurons are counted from the token usage each response reports, at the published per-model rates.
- **Call cap:** `AI_DAILY_CAP` = **300/day** (60 under `pnpm dev`). Each call first reserves a slot with an atomic conditional `UPDATE` in D1, so concurrent requests can't overshoot the cap.
- **Circuit breaker:** any Workers AI error (quota, timeout, outage) pauses AI for the rest of the UTC day.
- **Rate limit:** 15 agent runs per IP per 10 minutes, shared across webhook, paste, simulate and re-run. **Load demo inbox** is limited to 3 per 10 minutes.
- **Starter inbox:** **Load demo inbox** processes the seeded emails with the demo planner, so a reset spends no quota. Only new emails (simulate, paste, webhook, Email Routing) and **Re-run** use Workers AI.
- The Dashboard shows today's usage against both caps.

## Tech stack

- **Cloudflare Workers** + **Hono** API, **D1** (SQLite) storage, **Email Workers** for real inbound mail
- **Vite + React 19 + Tailwind CSS v4**, served by the same Worker through `@cloudflare/vite-plugin` (one `pnpm dev`, one `pnpm run deploy`)
- **Zod 4** for tool inputs, structured outputs and business-rule validation
- **Workers AI** (`@cf/zai-org/glm-4.7-flash`) as the free engine; **@anthropic-ai/sdk** / **openai** official SDKs when a paid key is set, all behind one `LLMProvider` interface
- **postal-mime** for raw RFC 822 / MIME parsing, **Resend** for outbound mail (optional)
- **Vitest** for unit tests, **TypeScript** everywhere, **pnpm**

## Run locally

Requires Node 20+ and pnpm.

```bash
pnpm install
pnpm dev            # applies local D1 migrations, then starts Vite + the Worker
```

Open the URL Vite prints (usually http://localhost:5173) and click **Load demo inbox**.

`pnpm dev` calls the real Workers AI through a remote binding (`"ai": { "remote": true }` in `wrangler.jsonc`), so run `npx wrangler login` first. Local runs share the account's free allowance, which is why dev gets the smaller 500-neuron budget. To stay fully offline, delete the `ai` block and the app runs on the demo planner. To use a paid model instead:

```bash
cp .dev.vars.example .dev.vars
# set ANTHROPIC_API_KEY (or OPENAI_API_KEY), optionally LLM_MODEL / RESEND_API_KEY
```

Restart `pnpm dev`, then click **Re-run** on any email to see the LLM's trace next to the rule-based one.

```bash
pnpm typecheck      # client, worker and test projects
pnpm test           # vitest: classifier, invoice extraction, agent loop, Workers AI loop + fallback, budget cap, rate limit, privacy guard, CSV
pnpm db:reset       # wipe local D1 state and re-apply migrations
```

### Try the webhook

```bash
curl -X POST http://localhost:5173/api/inbound \
  -H 'content-type: application/json' \
  -d '{
    "from": "noah.feldman@inbox.example",
    "fromName": "Noah Feldman",
    "subject": "Towels arrived damaged - order OT-10450",
    "text": "One towel has a big tear along the hem. Can you send a replacement?"
  }'
```

The response is the processed email: label, the agent's steps, the linked order and the drafted reply (now waiting under **Approve & send**). If `INBOUND_SECRET` is set, include the header `x-inbound-secret: <value>`. Agent-running endpoints return `429` with `Retry-After` past 15 requests per IP per 10 minutes.

### API

| Method & path | Purpose |
|---|---|
| `POST /api/inbound` | JSON webhook `{ from, fromName?, to?, subject, text, receivedAt? }` → runs the agent and returns the result |
| `POST /api/ingest/raw` | `{ raw }`: a pasted RFC 822 email |
| `POST /api/demo/simulate` · `POST /api/demo/reset` | Drop a random seeded email · reload the demo inbox |
| `GET /api/emails` · `GET /api/emails/:id` · `POST /api/emails/:id/reprocess` | Inbox, details with the agent trace, re-run |
| `GET /api/drafts?status=pending` · `PATCH /api/drafts/:id` · `POST /api/drafts/:id/approve` · `POST /api/drafts/:id/reject` | Approval queue |
| `GET /api/invoices` · `GET /api/invoices.csv` | Invoices and CSV export |
| `GET /api/stats` · `GET /api/status` | Dashboard numbers · current provider/model |

## Deploy

```bash
npx wrangler login
npx wrangler d1 create olive-thread-inbox-agent-demo   # copy the database_id into wrangler.jsonc
pnpm db:migrate:remote
npx wrangler secret put RESEND_API_KEY         # optional
npx wrangler secret put INBOUND_SECRET         # recommended for the public webhook
npx wrangler secret put ANTHROPIC_API_KEY      # optional: a paid key takes priority over the free Workers AI
pnpm run deploy                                # note: plain `pnpm deploy` is pnpm's own command
```

### Connect a real inbox (Cloudflare Email Routing → Email Worker)

The Worker exports an `email()` handler (`src/worker/index.ts`). It parses the raw MIME message with postal-mime and sends it through the same `ingestEmail()` → agent pipeline as every other ingestion path.

1. In the Cloudflare dashboard, open your domain → **Email** → **Email Routing** and enable it. Cloudflare adds the MX/TXT records.
2. Under **Routing rules**, create a custom address, for example `inbox@yourdomain.com`, and set the action to **Send to a Worker** → `ai-inbox-agent`.
   (Or use a catch-all rule. To forward from Gmail or Outlook, set up auto-forwarding to that address.)
3. Send an email to the address. It appears in the inbox with the source **Email Routing**, already processed.

To send approved replies for real, verify your domain in Resend and set `RESEND_FROM` (in `wrangler.jsonc` `vars`) to an address on that domain.

## Project structure

```
src/
  shared/types.ts            API types shared by the Worker and React
  worker/
    index.ts                 Hono routes + Email Workers email() handler
    ingest.ts                ingestEmail / reprocess (every ingestion path ends here)
    db.ts                    D1 queries, seeding, stats
    agent/
      run.ts                 runInboxAgent: executeTool (validate → run → record)
      tools.ts               the 5 tools + privacy guard
      schemas.ts             Zod: structured outputs, tool inputs, invoice business rules
      prompts.ts             agent / classifier / extractor / drafting prompts + shop policies
      rules.ts               deterministic classifier, invoice extractor, reply templates (demo)
      demo-planner.ts        rule-based planner that drives the same tools offline
    llm/                     LLMProvider interface + anthropic.ts · openai.ts · workers-ai.ts · demo.ts, budget.ts (cost guard)
    lib/                     raw email parsing, CSV export, Resend sender, D1 rate limiter
    seed/                    20 demo emails, 15 demo orders (fictional)
  client/                    React app (Inbox, Agent panel, Approvals, Invoices, Dashboard)
migrations/                  D1 schema
test/                        Vitest suites (run against the demo provider)
```

## Screenshots

Captured from the live deployment (Workers AI engine).

| Inbox + Agent panel | Escalated customer (dark) |
|---|---|
| ![Inbox](docs/inbox.png) | ![Inbox, dark](docs/inbox-dark.png) |
| **Approve & send** | **Invoices** |
| ![Approvals](docs/approvals.png) | ![Invoices](docs/invoices.png) |
| **Dashboard** | **Dashboard (dark)** |
| ![Dashboard](docs/dashboard.png) | ![Dashboard, dark](docs/dashboard-dark.png) |

| Mobile inbox | Mobile email | Mobile (dark) |
|---|---|---|
| ![Mobile inbox](docs/mobile-inbox.png) | ![Mobile email](docs/mobile.png) | ![Mobile dark](docs/mobile-dark.png) |

Dark versions of Approvals and Invoices: [`docs/approvals-dark.png`](docs/approvals-dark.png), [`docs/invoices-dark.png`](docs/invoices-dark.png).

## Design notes

- **The agent drafts, a human sends.** The model cannot send email; the approve endpoint is the only path to Resend.
- **Every step can be checked.** Each tool call carries a `why`, and its input and output are stored, so the owner can see *why* an email was escalated or which order a reply is based on.
- **Untrusted input.** Email bodies are wrapped in `<email_body>` and marked as data, not instructions. Tool inputs are validated with Zod before anything runs.
- **Same pipeline in tests.** The tests use the demo provider through the real `runInboxAgent()` and tool executor, so they cover the loop, validation and guard rails, not just the rules.

---

**Built by Adem Ben Abdallah**, AI Automation Engineer. Custom-code automations with LLM agents, Cloudflare Workers and TypeScript.
