import type { ReactNode } from "react";
import { CATEGORIES, CATEGORY_LABELS, ENGINE_LABELS, type AppStatus } from "../../shared/types";
import { api } from "../lib/api";
import { duration, minutesToHuman, money, shortModel } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { IconBolt, IconCheck, IconClock, IconFlag, IconInbox, IconReceipt, ToolIcon } from "./Icons";
import { CATEGORY_VAR, Eyebrow, Spinner, cx } from "./ui";

const TOOL_ORDER = ["classify_email", "lookup_order", "draft_reply", "extract_invoice", "escalate"];

export function DashboardView({ version, status }: { version: number; status: AppStatus | null }) {
  const stats = useAsync(api.stats, [version]);
  const s = stats.data;

  if (!s) {
    return (
      <div className="flex h-full items-center justify-center text-ink-3">
        <Spinner />
      </div>
    );
  }
  const maxCat = Math.max(1, ...CATEGORIES.map((c) => s.byCategory[c]));
  const maxTool = Math.max(1, ...Object.values(s.toolCalls));

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <h1 className="font-display text-[34px] leading-none font-semibold tracking-tight">Dashboard</h1>

        {/* Hero: time saved */}
        <section className="rise mt-6 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
          <div className="relative overflow-hidden rounded-2xl bg-olive px-6 py-7 text-paper md:px-8">
            <svg className="pointer-events-none absolute -right-6 -bottom-8 h-48 w-80 opacity-30" viewBox="0 0 320 190" aria-hidden>
              <path d="M0 170 C 90 120, 170 160, 320 20" stroke="var(--thread)" strokeWidth="5" fill="none" strokeDasharray="12 9" strokeLinecap="round" />
            </svg>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] opacity-75">Estimated time saved</div>
            <div className="font-display mt-2 text-[52px] leading-none font-semibold italic md:text-[64px]">≈ {minutesToHuman(s.minutesSaved)}</div>
            <p className="mt-4 max-w-md text-[13px] leading-relaxed opacity-80">
              Across {s.emailsProcessed} processed emails: 1.5 min triage each, 5 min per invoice keyed in, 6 min per reply drafted, 2 min per order lookup, 1 min per escalation.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Stat icon={<IconInbox />} label="Emails processed" value={s.emailsProcessed} />
            <Stat icon={<IconCheck />} label="Drafts awaiting approval" value={s.draftsAwaitingApproval} accent={s.draftsAwaitingApproval > 0} />
            <Stat icon={<IconFlag />} label="Escalations" value={s.escalations} accent={s.escalations > 0} />
            <Stat icon={<IconReceipt />} label="Invoices extracted" value={s.invoicesExtracted} />
          </div>
        </section>

        <section className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface p-5 md:p-6">
            <Eyebrow>Emails by category</Eyebrow>
            <ul className="mt-4 space-y-3">
              {CATEGORIES.map((c) => (
                <li key={c} className="grid grid-cols-[110px_1fr_32px] items-center gap-3 text-[13px]">
                  <span className="text-ink-2">{CATEGORY_LABELS[c]}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-paper-2">
                    <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${(s.byCategory[c] / maxCat) * 100}%`, background: CATEGORY_VAR[c] }} />
                  </span>
                  <span className="text-right font-mono tabular-nums">{s.byCategory[c]}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-5 md:p-6">
            <Eyebrow>Agent tool calls</Eyebrow>
            <ul className="mt-4 space-y-3">
              {TOOL_ORDER.map((t) => (
                <li key={t} className="grid grid-cols-[150px_1fr_32px] items-center gap-3 text-[13px]">
                  <span className="flex items-center gap-2 font-mono text-[12px] text-ink-2">
                    <ToolIcon tool={t} width={13} height={13} /> {t}
                  </span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-paper-2">
                    <span className="block h-full rounded-full bg-olive-2 transition-[width] duration-700" style={{ width: `${((s.toolCalls[t] ?? 0) / maxTool) * 100}%` }} />
                  </span>
                  <span className="text-right font-mono tabular-nums">{s.toolCalls[t] ?? 0}</span>
                </li>
              ))}
            </ul>
            <div className="stitch-t mt-5 grid grid-cols-2 gap-3 pt-4 text-[12.5px]">
              <div>
                <div className="flex items-center gap-1.5 text-ink-3">
                  <IconClock width={13} height={13} /> Avg. time per email
                </div>
                <div className="mt-0.5 font-mono text-[15px]">{duration(s.avgProcessingMs)}</div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-ink-3">
                  <IconBolt width={13} height={13} /> Engine
                </div>
                <div className="mt-0.5 truncate text-[13px]">
                  {status ? (
                    <>
                      {ENGINE_LABELS[status.provider]}
                      {status.provider !== "demo" && <span className="font-mono text-ink-3"> · {shortModel(status.model)}</span>}
                    </>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
              <div>
                <div className="text-ink-3">Replies sent</div>
                <div className="mt-0.5 font-mono text-[15px]">{s.draftsSent}</div>
              </div>
              <div>
                <div className="text-ink-3">Invoices payable</div>
                <div className="mt-0.5 font-mono text-[13px]">{s.invoiceTotals.length ? s.invoiceTotals.map((t) => money(t.total, t.currency)).join(" + ") : "—"}</div>
              </div>
            </div>
            {status?.aiBudget && (
              <div className="stitch-t mt-4 pt-4 text-[12.5px]">
                <div className="flex items-center justify-between text-ink-3">
                  <span>Free Workers AI quota today (resets 00:00 UTC)</span>
                  {status.aiBudget.tripped && <span className="font-semibold text-thread">paused</span>}
                </div>
                <QuotaBar label="calls" used={status.aiBudget.calls} cap={status.aiBudget.callCap} />
                <QuotaBar label="neurons" used={status.aiBudget.neurons} cap={status.aiBudget.neuronCap} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function QuotaBar({ label, used, cap }: { label: string; used: number; cap: number }) {
  const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 100;
  return (
    <div className="mt-2 grid grid-cols-[70px_1fr_96px] items-center gap-3">
      <span className="text-ink-2">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-paper-2">
        <span className={cx("block h-full rounded-full", pct >= 90 ? "bg-thread" : "bg-gold")} style={{ width: `${pct}%` }} />
      </span>
      <span className="text-right font-mono tabular-nums text-ink-3">
        {used.toLocaleString()} / {cap.toLocaleString()}
      </span>
    </div>
  );
}

function Stat({ icon, label, value, accent }: { icon: ReactNode; label: string; value: number; accent?: boolean }) {
  return (
    <div className={cx("flex flex-col justify-between rounded-2xl border bg-surface p-4", accent ? "border-thread/45" : "border-line")}>
      <div className={cx("flex items-center gap-1.5 text-[11.5px] font-medium", accent ? "text-thread" : "text-ink-3")}>
        {icon}
        {label}
      </div>
      <div className={cx("font-display mt-3 text-[38px] leading-none font-semibold tabular-nums", accent && "text-thread")}>{value}</div>
    </div>
  );
}
