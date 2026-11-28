// Cost guard for Workers AI. Every model call first *reserves* a slot in today's
// D1 row (atomic conditional UPDATE), so concurrent requests cannot overshoot the
// cap by more than the calls already in flight. Neurons are added from the token
// usage each response reports. Any Workers AI error "trips" the day: everything
// falls back to the offline demo rules until 00:00 UTC.

export interface BudgetCaps {
  /** Max Workers AI calls per UTC day. */
  calls: number;
  /** Max estimated Neurons per UTC day (free allocation is 10,000/day per account). */
  neurons: number;
}

export interface BudgetStatus {
  day: string;
  calls: number;
  neurons: number;
  caps: BudgetCaps;
  tripped: string | null;
  available: boolean;
  reason: string | null;
}

export const todayUTC = (now = new Date()) => now.toISOString().slice(0, 10);

export class AiBudget {
  constructor(
    private db: D1Database,
    readonly caps: BudgetCaps,
    private now: () => Date = () => new Date(),
  ) {}

  async status(): Promise<BudgetStatus> {
    const day = todayUTC(this.now());
    const row = await this.db
      .prepare("SELECT calls, neurons, tripped_reason FROM ai_usage WHERE day = ?")
      .bind(day)
      .first<{ calls: number; neurons: number; tripped_reason: string | null }>();
    const calls = row?.calls ?? 0;
    const neurons = Math.round(row?.neurons ?? 0);
    const tripped = row?.tripped_reason ?? null;
    const reason = tripped
      ? `Workers AI paused for today after an error (${tripped})`
      : calls >= this.caps.calls
        ? `Daily Workers AI cap reached (${this.caps.calls} calls)`
        : neurons >= this.caps.neurons
          ? `Daily Workers AI neuron budget reached (~${this.caps.neurons} neurons)`
          : null;
    return { day, calls, neurons, caps: this.caps, tripped, available: reason === null, reason };
  }

  /** Atomically claim one call. Returns false when the day is capped or tripped. */
  async reserve(): Promise<boolean> {
    const day = todayUTC(this.now());
    const [, res] = await this.db.batch<{ calls: number }>([
      this.db.prepare("INSERT OR IGNORE INTO ai_usage (day) VALUES (?)").bind(day),
      this.db
        .prepare(
          `UPDATE ai_usage SET calls = calls + 1
           WHERE day = ? AND tripped_reason IS NULL AND calls < ? AND neurons < ?
           RETURNING calls`,
        )
        .bind(day, this.caps.calls, this.caps.neurons),
    ]);
    return (res?.results.length ?? 0) > 0;
  }

  async addNeurons(neurons: number): Promise<void> {
    if (!(neurons > 0)) return;
    await this.db
      .prepare("UPDATE ai_usage SET neurons = neurons + ? WHERE day = ?")
      .bind(neurons, todayUTC(this.now()))
      .run();
  }

  /** Stop using Workers AI until tomorrow (UTC). */
  async trip(reason: string): Promise<void> {
    const day = todayUTC(this.now());
    await this.db.batch([
      this.db.prepare("INSERT OR IGNORE INTO ai_usage (day) VALUES (?)").bind(day),
      this.db
        .prepare("UPDATE ai_usage SET tripped_reason = COALESCE(tripped_reason, ?), tripped_at = COALESCE(tripped_at, ?) WHERE day = ?")
        .bind(reason.slice(0, 300), this.now().toISOString(), day),
    ]);
  }
}

/** Published Workers AI rates, Neurons per 1M tokens (input / output). */
export const NEURON_RATES: Record<string, { input: number; output: number }> = {
  "@cf/zai-org/glm-4.7-flash": { input: 5_500, output: 36_400 },
  "@cf/google/gemma-4-26b-a4b-it": { input: 9_091, output: 27_273 },
  "@cf/openai/gpt-oss-20b": { input: 18_182, output: 27_273 },
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { input: 26_668, output: 204_805 },
};
/** Unknown models are costed pessimistically (llama-3.3-70b rates). */
const FALLBACK_RATE = { input: 26_668, output: 204_805 };

export function estimateNeurons(model: string, usage: { prompt_tokens?: number; completion_tokens?: number }): number {
  const rate = NEURON_RATES[model] ?? FALLBACK_RATE;
  return ((usage.prompt_tokens ?? 0) * rate.input + (usage.completion_tokens ?? 0) * rate.output) / 1_000_000;
}

/**
 * The 10,000 free Neurons/day are shared by every Workers AI app on the account, so this
 * app only claims a slice: AI_DAILY_NEURON_BUDGET (default 2,500; local dev uses 500).
 */
export function parseCaps(env: { AI_DAILY_CAP?: string; AI_DAILY_NEURON_BUDGET?: string; AI_DAILY_NEURON_CAP?: string }): BudgetCaps {
  const num = (v: string | undefined, d: number) => {
    const n = Number.parseInt(v ?? "", 10);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };
  return { calls: num(env.AI_DAILY_CAP, 300), neurons: num(env.AI_DAILY_NEURON_BUDGET ?? env.AI_DAILY_NEURON_CAP, 2_500) };
}
