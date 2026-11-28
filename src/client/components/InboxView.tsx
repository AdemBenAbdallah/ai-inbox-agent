import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_LABELS, type Category, type EmailDetail, type EmailListItem } from "../../shared/types";
import { api } from "../lib/api";
import { dueLabel, fullDate, initials, money, relativeTime, shortDate } from "../lib/format";
import { AgentPanel } from "./AgentPanel";
import { DraftEditor } from "./DraftEditor";
import { IconBack, IconFlag, IconInbox, IconPen, IconPlus, IconReceipt } from "./Icons";
import type { Toast } from "./Toasts";
import { Button, CATEGORY_VAR, CategoryTag, Eyebrow, Spinner, UrgencyBadge, cx } from "./ui";

type Filter = "all" | "escalated" | Category;

const SOURCE_LABEL: Record<EmailListItem["source"], string> = {
  seed: "Demo inbox",
  simulated: "Simulated",
  paste: "Pasted",
  webhook: "Webhook",
  "email-worker": "Email Routing",
};

interface Props {
  emails: EmailListItem[] | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBack: () => void;
  fresh: Set<string>;
  version: number;
  onChanged: () => void;
  onResetDemo: () => void;
  resetting: boolean;
  onSimulate: () => void;
  toast: (t: Omit<Toast, "id">) => void;
}

export function InboxView(p: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [detail, setDetail] = useState<EmailDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: p.emails?.length ?? 0, escalated: 0 };
    for (const e of p.emails ?? []) {
      if (e.escalated) c.escalated = (c.escalated ?? 0) + 1;
      if (e.category) c[e.category] = (c[e.category] ?? 0) + 1;
    }
    return c;
  }, [p.emails]);

  const visible = useMemo(
    () =>
      (p.emails ?? []).filter((e) =>
        filter === "all" ? true : filter === "escalated" ? e.escalated : e.category === filter,
      ),
    [p.emails, filter],
  );

  // Load the selected email (and mark it read).
  useEffect(() => {
    if (!p.selectedId) {
      setDetail(null);
      return;
    }
    let alive = true;
    setLoadingDetail(true);
    api
      .email(p.selectedId)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
        if (!d.read) api.markRead(d.id).then(p.onChanged, () => {});
      })
      .catch(() => alive && setDetail(null))
      .finally(() => alive && setLoadingDetail(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.selectedId, p.version]);

  // Auto-select the newest email on wide screens.
  useEffect(() => {
    if (!p.selectedId && p.emails?.length && window.matchMedia("(min-width: 1024px)").matches) {
      p.onSelect(p.emails[0]!.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.emails, p.selectedId]);

  const reprocess = async () => {
    if (!detail) return;
    setReprocessing(true);
    try {
      const d = await api.reprocess(detail.id);
      setDetail(d);
      p.onChanged();
      p.toast({ tone: d.status === "failed" ? "error" : "ok", title: "Agent re-ran", body: d.status === "failed" ? d.error ?? "" : `${d.steps.length} tool calls` });
    } catch (e) {
      p.toast({ tone: "error", title: "Re-run failed", body: (e as Error).message });
    } finally {
      setReprocessing(false);
    }
  };

  if (p.emails && p.emails.length === 0) {
    return <EmptyInbox onReset={p.onResetDemo} resetting={p.resetting} onSimulate={p.onSimulate} />;
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)_minmax(340px,400px)]">
      {/* ── List ─────────────────────────────────────────── */}
      <section className={cx("flex min-h-0 min-w-0 flex-col border-r border-line", p.selectedId && "hidden lg:flex")} aria-label="Emails">
        <div className="stitch-b px-3 pt-3 pb-2.5">
          <div className="flex items-baseline justify-between px-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Inbox</h1>
            <span className="text-xs text-ink-3 tabular-nums">{visible.length} shown</span>
          </div>
          <div className="scroll-thin -mx-1 mt-2 flex gap-1 overflow-x-auto px-1 pb-1">
            {(["all", "escalated", ...CATEGORIES] as Filter[]).map((f) => {
              const n = counts[f] ?? 0;
              if (f !== "all" && n === 0) return null;
              const active = filter === f;
              const color = f !== "all" && f !== "escalated" ? CATEGORY_VAR[f] : f === "escalated" ? "var(--thread)" : undefined;
              return (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cx(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                    active ? "border-ink bg-ink text-paper" : "border-line-2 text-ink-2 hover:border-ink-3",
                  )}
                >
                  {color && <span className="size-1.5 rounded-full" style={{ background: active ? "var(--paper)" : color }} />}
                  {f === "all" ? "All" : f === "escalated" ? "Escalated" : CATEGORY_LABELS[f]}
                  <span className={cx("tabular-nums", active ? "opacity-70" : "text-ink-3")}>{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {p.emails === null &&
            Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="stitch-b px-4 py-3.5">
                <div className="h-3 w-1/3 animate-pulse rounded bg-paper-2" />
                <div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-paper-2" />
              </li>
            ))}
          {visible.map((e, i) => (
            <EmailRow key={e.id} email={e} active={e.id === p.selectedId} fresh={p.fresh.has(e.id)} onClick={() => p.onSelect(e.id)} delay={i} />
          ))}
        </ul>
      </section>

      {/* ── Email ────────────────────────────────────────── */}
      <section className={cx("min-h-0 overflow-y-auto scroll-thin", !p.selectedId && "hidden lg:block")} aria-label="Email">
        {!p.selectedId ? (
          <Placeholder />
        ) : loadingDetail && !detail ? (
          <div className="flex h-full items-center justify-center text-ink-3">
            <Spinner />
          </div>
        ) : detail ? (
          <>
            <EmailView email={detail} onBack={p.onBack} onDraftChanged={(d) => { setDetail({ ...detail, draft: d }); p.onChanged(); }} toast={p.toast} />
            {/* Agent panel stacks under the email below xl */}
            <div className="xl:hidden border-t border-line">
              <AgentPanel email={detail} onReprocess={reprocess} reprocessing={reprocessing} />
            </div>
          </>
        ) : (
          <Placeholder text="That email could not be found." />
        )}
      </section>

      {/* ── Agent ────────────────────────────────────────── */}
      <aside className="hidden min-h-0 overflow-y-auto scroll-thin border-l border-line bg-surface-2/60 xl:block" aria-label="Agent activity">
        {detail ? <AgentPanel email={detail} onReprocess={reprocess} reprocessing={reprocessing} /> : <Placeholder text="Agent activity appears here." />}
      </aside>
    </div>
  );
}

function EmailRow({ email: e, active, fresh, onClick, delay }: { email: EmailListItem; active: boolean; fresh: boolean; onClick: () => void; delay: number }) {
  return (
    <li className={cx("stitch-b", fresh && "arrive")}>
      <button
        onClick={onClick}
        className={cx(
          "rise group relative block w-full px-4 py-3 text-left transition-colors",
          active ? "bg-olive-soft/70" : "hover:bg-paper-2/70",
        )}
        style={{ animationDelay: `${Math.min(delay, 12) * 25}ms` }}
      >
        {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-olive" />}
        <div className="flex items-center gap-2">
          {!e.read && <span className="size-2 shrink-0 rounded-full bg-olive" aria-label="Unread" />}
          <span className={cx("truncate text-[13.5px]", e.read ? "text-ink-2" : "font-semibold text-ink")}>{e.fromName}</span>
          <span className="ml-auto shrink-0 text-[11px] text-ink-3 tabular-nums">{relativeTime(e.receivedAt)}</span>
        </div>
        <div className={cx("mt-0.5 truncate text-[13px]", e.read ? "text-ink-2" : "text-ink font-medium")}>{e.subject}</div>
        <div className="mt-0.5 truncate text-[12px] text-ink-3">{e.snippet}</div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {e.status === "processing" ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-ink-3"><Spinner /> Agent working…</span>
          ) : e.status === "failed" ? (
            <span className="text-[11px] font-medium text-thread">Agent failed</span>
          ) : (
            <CategoryTag category={e.category} />
          )}
          <UrgencyBadge urgency={e.urgency} />
          {e.escalated && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-thread">
              <IconFlag width={12} height={12} /> Escalated
            </span>
          )}
          {e.hasInvoice && (
            <span className="inline-flex items-center gap-1 text-[11px] text-ink-2">
              <IconReceipt width={12} height={12} /> Invoice
            </span>
          )}
          {e.draftStatus === "pending" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-olive">
              <IconPen width={12} height={12} /> Draft ready
            </span>
          )}
          {e.draftStatus === "sent" && <span className="text-[11px] text-ink-3">Replied</span>}
        </div>
      </button>
    </li>
  );
}

function EmailView({
  email: e,
  onBack,
  onDraftChanged,
  toast,
}: {
  email: EmailDetail;
  onBack: () => void;
  onDraftChanged: (d: NonNullable<EmailDetail["draft"]>) => void;
  toast: Props["toast"];
}) {
  return (
    <article className="rise mx-auto max-w-[760px] px-5 py-6 md:px-8 md:py-8" key={e.id}>
      <button onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink lg:hidden">
        <IconBack /> Inbox
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <CategoryTag category={e.category} size="md" />
        <UrgencyBadge urgency={e.urgency} />
        <span className="text-[11px] text-ink-3">via {SOURCE_LABEL[e.source]}</span>
      </div>
      <h2 className="font-display mt-3 text-[28px] leading-[1.15] font-semibold tracking-tight text-balance md:text-[32px]">{e.subject}</h2>

      <div className="stitch-b mt-5 flex items-center gap-3 pb-5">
        <div
          className="grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-semibold text-paper"
          style={{ background: e.category ? CATEGORY_VAR[e.category] : "var(--ink-3)" }}
        >
          {initials(e.fromName)}
        </div>
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold">{e.fromName}</div>
          <div className="truncate text-[12.5px] text-ink-3">
            {e.fromEmail} → {e.toEmail}
          </div>
        </div>
        <time className="ml-auto shrink-0 text-right text-[12px] text-ink-3" dateTime={e.receivedAt}>
          {fullDate(e.receivedAt)}
        </time>
      </div>

      {e.escalated && (
        <div className="mt-5 flex gap-3 rounded-xl border border-thread/40 bg-thread-soft/60 px-4 py-3">
          <IconFlag className="mt-0.5 shrink-0 text-thread" />
          <div>
            <div className="text-[13px] font-semibold text-thread">Escalated for a human</div>
            <div className="mt-0.5 text-[13px] text-ink-2">{e.escalationReason}</div>
          </div>
        </div>
      )}

      <div className="mt-6 whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-ink">{e.bodyText}</div>

      {e.invoice && (
        <section className="mt-8">
          <Eyebrow className="mb-2">Extracted invoice</Eyebrow>
          <InvoiceCard invoice={e.invoice} />
        </section>
      )}

      {e.draft && (
        <section className="mt-8">
          <Eyebrow className="mb-2">
            {e.draft.status === "pending" ? "Drafted reply · waiting for you" : e.draft.status === "sent" ? "Reply · sent" : "Drafted reply · rejected"}
          </Eyebrow>
          <DraftEditor draft={e.draft} onChanged={onDraftChanged} toast={toast} />
        </section>
      )}
    </article>
  );
}

function InvoiceCard({ invoice: inv }: { invoice: NonNullable<EmailDetail["invoice"]> }) {
  const due = dueLabel(inv.dueDate);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 px-4 py-3.5">
        <div>
          <div className="text-[12px] text-ink-3">{inv.vendor}</div>
          <div className="font-mono text-[13px]">#{inv.invoiceNumber}</div>
        </div>
        <div className="ml-auto text-right">
          <div className="font-display text-2xl font-semibold tabular-nums">{money(inv.amount, inv.currency)}</div>
          <div className={cx("text-[12px]", due.tone === "overdue" || due.tone === "soon" ? "font-semibold text-thread" : "text-ink-3")}>
            {shortDate(inv.dueDate)} · {due.text}
          </div>
        </div>
      </div>
      {inv.lineItems.length > 0 && (
        <table className="w-full text-[12.5px]">
          <tbody>
            {inv.lineItems.map((li, i) => (
              <tr key={i} className="stitch-t">
                <td className="px-4 py-2 text-ink-2">{li.description}</td>
                <td className="px-2 py-2 text-right font-mono text-ink-3 whitespace-nowrap">
                  {li.quantity} × {li.unitPrice.toFixed(2)}
                </td>
                <td className="px-4 py-2 text-right font-mono whitespace-nowrap">{li.amount.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Placeholder({ text = "Pick an email to see what the agent did." }: { text?: string }) {
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-3 p-8 text-center text-ink-3">
      <IconInbox width={28} height={28} />
      <p className="max-w-56 text-[13px]">{text}</p>
    </div>
  );
}

function EmptyInbox({ onReset, resetting, onSimulate }: { onReset: () => void; resetting: boolean; onSimulate: () => void }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="rise max-w-lg text-center">
        <div className="font-display text-[44px] leading-none font-semibold italic tracking-tight">A quiet inbox.</div>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-ink-2">
          Load the demo inbox for <em>Olive &amp; Thread</em> — a fictional linen &amp; homeware shop — and watch the agent
          classify each email, pull out supplier invoices, look up orders and draft replies for your approval.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={onReset} busy={resetting} className="h-10 px-5 text-[14px]">
            {resetting ? "Agent is working through the inbox…" : "Load demo inbox"}
          </Button>
          <Button variant="outline" icon={<IconPlus />} onClick={onSimulate} className="h-10 px-4 text-[14px]">
            Just one email
          </Button>
        </div>
        <p className="mt-5 text-[12px] text-ink-3">All people, companies and orders are fictional demo data.</p>
      </div>
    </div>
  );
}
