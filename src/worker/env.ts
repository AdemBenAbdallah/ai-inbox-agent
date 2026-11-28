export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BUSINESS_NAME: string;
  SUPPORT_ADDRESS: string;
  RESEND_FROM: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  LLM_MODEL?: string;
  RESEND_API_KEY?: string;
  INBOUND_SECRET?: string;
}
