import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CATEGORY_LABELS, type Category, type Sentiment, type Urgency } from "../../shared/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export const CATEGORY_VAR: Record<Category, string> = {
  support: "var(--cat-support)",
  sales_lead: "var(--cat-sales)",
  invoice: "var(--cat-invoice)",
  order_issue: "var(--cat-order)",
  newsletter: "var(--cat-news)",
  spam: "var(--cat-spam)",
};

export function CategoryTag({ category, size = "sm" }: { category: Category | null; size?: "sm" | "md" }) {
  if (!category) {
    return <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-ink-3 border border-dashed border-line-2">Unlabeled</span>;
  }
  const color = CATEGORY_VAR[category];
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap border border-dashed",
        size === "sm" ? "px-2 py-[1px] text-[11px]" : "px-2.5 py-0.5 text-xs",
      )}
      style={{ color, borderColor: `color-mix(in oklab, ${color} 55%, transparent)`, background: `color-mix(in oklab, ${color} 9%, transparent)` }}
    >
      <span className="size-1.5 rounded-full" style={{ background: color }} />
      {CATEGORY_LABELS[category]}
    </span>
  );
}

export function UrgencyBadge({ urgency }: { urgency: Urgency | null }) {
  if (urgency !== "urgent" && urgency !== "high") return null;
  return (
    <span
      className={cx(
        "inline-flex items-center rounded px-1.5 py-[1px] text-[10px] font-semibold uppercase tracking-wider",
        urgency === "urgent" ? "bg-thread text-paper" : "bg-thread-soft text-thread",
      )}
    >
      {urgency}
    </span>
  );
}

const SENTIMENT: Record<Sentiment, { label: string; glyph: string }> = {
  positive: { label: "Positive", glyph: "◡" },
  neutral: { label: "Neutral", glyph: "—" },
  negative: { label: "Negative", glyph: "◠" },
  angry: { label: "Angry", glyph: "‼" },
};
export function SentimentText({ sentiment }: { sentiment: Sentiment | null }) {
  if (!sentiment) return <span className="text-ink-3">—</span>;
  const s = SENTIMENT[sentiment];
  return (
    <span className={cx(sentiment === "angry" && "text-thread font-semibold", sentiment === "negative" && "text-thread")}>
      <span className="font-mono mr-1">{s.glyph}</span>
      {s.label}
    </span>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "outline" | "danger"; icon?: ReactNode; busy?: boolean };
export function Button({ variant = "outline", icon, busy, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium transition-[background,color,box-shadow,transform] active:translate-y-px disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap",
        variant === "primary" && "bg-olive text-paper hover:bg-olive-2 shadow-[0_1px_0_0_color-mix(in_oklab,var(--ink)_25%,transparent)]",
        variant === "outline" && "border border-line-2 bg-surface text-ink hover:bg-surface-2",
        variant === "ghost" && "text-ink-2 hover:bg-paper-2 hover:text-ink",
        variant === "danger" && "border border-line-2 bg-surface text-thread hover:bg-thread-soft",
        className,
      )}
    >
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={14} height={14} className={cx("spin", className)} aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" fill="none" strokeDasharray="4 4" />
    </svg>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-xl border border-line bg-surface", className)}>{children}</div>;
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-3", className)}>{children}</div>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="font-mono text-[10px] rounded border border-line-2 px-1 text-ink-3">{children}</kbd>;
}
