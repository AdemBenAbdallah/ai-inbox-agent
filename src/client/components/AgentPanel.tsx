import { CATEGORY_LABELS, ENGINE_LABELS, type AgentStep, type Category, type EmailDetail, type Order } from "../../shared/types";
import { duration, money, shortDate, shortModel } from "../lib/format";
import { IconAlert, IconRefresh, ToolIcon } from "./Icons";
import { Button, CATEGORY_VAR, CategoryTag, Eyebrow, SentimentText, cx } from "./ui";

export function AgentPanel({ email: e, onReprocess, reprocessing }: { email: EmailDetail; onReprocess: () => void; reprocessing: boolean }) {
  const c = e.classification;
  return (
    <div className="rise px-5 py-6" key={e.id}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <Eyebrow>Agent run</Eyebrow>
          <div className="mt-1.5">
            {e.provider ? (
              <span
                className={cx(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium",
                  e.provider === "demo" ? "border-dashed border-gold/60 bg-gold/10 text-gold" : "border-olive-2/50 bg-olive-soft text-olive",
                )}
              >
                <span className={cx("size-1.5 rounded-full", e.provider === "demo" ? "bg-gold" : "bg-olive-2")} />
                {ENGINE_LABELS[e.provider]}
                {e.provider !== "demo" && <span className="font-mono font-normal opacity-80">· {shortModel(e.model)}</span>}
              </span>
            ) : (
              <span className="text-[12px] text-ink-3">Not processed yet</span>
            )}
          </div>
          <div className="mt-0.5 text-[12px] text-ink-3 tabular-nums">
            {e.steps.length} tool call{e.steps.length === 1 ? "" : "s"} · {duration(e.processingMs)}
          </div>
        </div>
        <Button variant="ghost" icon={<IconRefresh />} onClick={onReprocess} busy={reprocessing} title="Run the agent again on this email">
          Re-run
        </Button>
      </div>

      {e.status === "failed" && (
        <div className="mt-4 flex gap-2 rounded-lg border border-thread/50 bg-thread-soft/60 px-3 py-2.5 text-[12.5px] text-thread">
          <IconAlert className="mt-0.5 shrink-0" />
          <span>{e.error ?? "The agent failed on this email."}</span>
        </div>
      )}

      {e.fallbackReason && (
        <div className="mt-4 rounded-lg border border-dashed border-gold/60 bg-gold/[0.07] px-3 py-2.5 text-[12px] leading-relaxed text-ink-2">
          <span className="font-semibold text-gold">Engine note · </span>
          {e.fallbackReason}
        </div>
      )}

      {e.agentSummary && (
        <blockquote className="font-display mt-5 border-l-2 border-olive pl-3.5 text-[16px] leading-snug italic text-ink">
          {e.agentSummary}
        </blockquote>
      )}

      {c && (
        <div className="mt-6 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <CategoryTag category={c.category} size="md" />
            <Confidence value={c.confidence} category={c.category} />
          </div>
          <dl className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
            <dt className="text-ink-3">Urgency</dt>
            <dd className={cx("capitalize", (c.urgency === "urgent" || c.urgency === "high") && "font-semibold text-thread")}>{c.urgency}</dd>
            <dt className="text-ink-3">Sentiment</dt>
            <dd>
              <SentimentText sentiment={c.sentiment} />
            </dd>
            {c.orderNumbers.length > 0 && (
              <>
                <dt className="text-ink-3">Orders</dt>
                <dd className="font-mono text-[12px]">{c.orderNumbers.join(", ")}</dd>
              </>
            )}
          </dl>
          <p className="stitch-t mt-3.5 pt-3 text-[12.5px] leading-relaxed text-ink-2">{c.reasoning}</p>
        </div>
      )}

      {e.steps.length > 0 && (
        <div className="mt-7">
          <Eyebrow className="mb-3">What it did, and why</Eyebrow>
          <ol className="relative">
            <span className="thread-line absolute top-3 bottom-3 left-[13px] w-[2px]" aria-hidden />
            {e.steps.map((s) => (
              <StepItem key={s.index} step={s} />
            ))}
          </ol>
        </div>
      )}

      {e.orders.length > 0 && (
        <div className="mt-6">
          <Eyebrow className="mb-2">Linked order{e.orders.length > 1 ? "s" : ""}</Eyebrow>
          <div className="space-y-2">
            {e.orders.map((o) => (
              <OrderCard key={o.orderNumber} order={o} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Confidence({ value, category }: { value: number; category: Category }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2" title={`Confidence ${pct}%`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-paper-2">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: CATEGORY_VAR[category] }} />
      </div>
      <span className="font-mono text-[11px] text-ink-3 tabular-nums">{pct}%</span>
    </div>
  );
}

function resultLine(s: AgentStep): string {
  const out = s.output as Record<string, unknown> | null;
  if (s.isError) return String((out as { error?: string } | null)?.error ?? "Error");
  switch (s.tool) {
    case "classify_email": {
      const o = out as { category: Category; confidence: number };
      return `→ ${CATEGORY_LABELS[o.category]} (${Math.round(o.confidence * 100)}%)`;
    }
    case "extract_invoice": {
      const inv = (out as { invoice: { amount: number; currency: string; due_date: string | null; line_items: unknown[] } }).invoice;
      return `→ ${money(inv.amount, inv.currency)} · ${inv.line_items.length} line items${inv.due_date ? ` · due ${shortDate(inv.due_date)}` : ""}`;
    }
    case "lookup_order": {
      const o = out as { matches: number; orders: Order[] };
      return o.matches === 0 ? "→ No matching orders" : `→ ${o.orders.map((x) => `${x.orderNumber} (${x.status})`).join(", ")}`;
    }
    case "draft_reply":
      return `→ Draft queued for approval`;
    case "escalate":
      return `→ Flagged ${(out as { severity: string }).severity} for a human`;
    default:
      return "";
  }
}

function inputLine(s: AgentStep): string | null {
  const i = s.input as Record<string, unknown> | null;
  if (!i) return null;
  if (s.tool === "lookup_order") return [i.order_number && `order ${i.order_number}`, i.customer_email && `email ${i.customer_email}`].filter(Boolean).join(" · ") || null;
  if (s.tool === "draft_reply") return `tone: ${i.tone}${i.order_number ? ` · order ${i.order_number}` : ""}`;
  if (s.tool === "escalate") return String(i.reason ?? "");
  return null;
}

function StepItem({ step: s }: { step: AgentStep }) {
  const inLine = inputLine(s);
  return (
    <li className="relative pb-5 pl-10 last:pb-0">
      <span
        className={cx(
          "absolute left-0 top-0 grid size-7 place-items-center rounded-full border-[1.5px] bg-surface",
          s.isError ? "border-thread text-thread" : s.tool === "escalate" ? "border-thread bg-thread text-paper" : "border-olive-2 text-olive",
        )}
      >
        <ToolIcon tool={s.tool} width={13} height={13} />
      </span>
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-[12.5px] font-semibold">{s.tool}</span>
        <span className="font-mono text-[10.5px] text-ink-3 tabular-nums">{duration(s.durationMs)}</span>
      </div>
      {s.why && <p className="mt-1 text-[13px] leading-snug text-ink-2">{s.why}</p>}
      {inLine && <p className="mt-1 text-[12px] text-ink-3">{inLine}</p>}
      <p className={cx("mt-1 text-[12px] font-medium", s.isError ? "text-thread" : "text-olive")}>{resultLine(s)}</p>
      <details className="group mt-1.5">
        <summary className="cursor-pointer list-none text-[11px] text-ink-3 hover:text-ink-2 [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Show input / output</span>
          <span className="hidden group-open:inline">Hide input / output</span>
        </summary>
        <div className="mt-2 space-y-2">
          <JsonBlock label="input" value={s.input} />
          <JsonBlock label="output" value={s.output} />
        </div>
      </details>
    </li>
  );
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-paper">
      <div className="stitch-b px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-ink-3">{label}</div>
      <pre className="scroll-thin max-h-64 overflow-auto px-2.5 py-2 font-mono text-[11px] leading-relaxed text-ink-2">{JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

function OrderCard({ order: o }: { order: Order }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-3.5 py-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono font-semibold">{o.orderNumber}</span>
        <span
          className={cx(
            "rounded-full px-2 py-[1px] text-[10.5px] font-semibold uppercase tracking-wider",
            o.status === "delivered" && "bg-olive-soft text-olive",
            o.status === "shipped" && "bg-paper-2 text-ink-2",
            o.status === "processing" && "bg-gold/15 text-gold",
            (o.status === "cancelled" || o.status === "returned") && "bg-thread-soft text-thread",
          )}
        >
          {o.status}
        </span>
      </div>
      <div className="mt-1 text-ink-2">{o.customerName}</div>
      <ul className="mt-2 space-y-0.5 text-ink-2">
        {o.items.map((it, i) => (
          <li key={i} className="flex justify-between gap-2">
            <span className="truncate">
              {it.quantity} × {it.name}
            </span>
            <span className="font-mono">{money(it.price * it.quantity, o.currency)}</span>
          </li>
        ))}
      </ul>
      {o.trackingNumber && (
        <div className="stitch-t mt-2 pt-2 text-ink-3">
          {o.carrier} · <span className="font-mono">{o.trackingNumber}</span>
        </div>
      )}
    </div>
  );
}
