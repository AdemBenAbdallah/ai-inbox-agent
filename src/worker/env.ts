export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Workers AI binding (free daily allocation). Optional so the app still runs without it. */
  AI?: Ai;
  BUSINESS_NAME: string;
  SUPPORT_ADDRESS: string;
  RESEND_FROM: string;
  /** Daily cost guard for Workers AI. */
  AI_DAILY_CAP?: string;
  AI_DAILY_NEURON_BUDGET?: string;
  WORKERS_AI_MODEL?: string;
  /** Requests per IP per 10 minutes on ingestion endpoints. */
  RATE_LIMIT_PER_10_MIN?: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  LLM_MODEL?: string;
  RESEND_API_KEY?: string;
  INBOUND_SECRET?: string;
}
