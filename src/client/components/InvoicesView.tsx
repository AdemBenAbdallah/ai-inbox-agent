import { Fragment, useMemo, useState } from "react";
import { api } from "../lib/api";
import { daysUntil, dueLabel, money, shortDate } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { IconDownload, IconReceipt } from "./Icons";
import { Spinner, cx } from "./ui";

export function InvoicesView({ version, openEmail }: { version: number; openEmail: (id: string) => void }) {
  const invoices = useAsync(api.invoices, [version]);
  const [open, setOpen] = useState<string | null>(null);

  const summary = useMemo(() => {
    const list = invoices.data ?? [];
    const totals = new Map<string, number>();
    let soon = 0;
    let overdue = 0;
    for (const inv of list) {
      totals.set(inv.currency, (totals.get(inv.currency) ?? 0) + inv.amount);
      if (inv.dueDate) {
        const n = daysUntil(inv.dueDate);
        if (n < 0) overdue++;
        else if (n <= 7) soon++;
      }
    }
    return { totals: [...totals.entries()], soon, overdue, count: list.length };
  }, [invoices.data]);

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[34px] leading-none font-semibold tracking-tight">Invoices</h1>
            <p className="mt-2 max-w-xl text-[14px] text-ink-2">Supplier bills the agent found in email bodies, validated and ready for bookkeeping.</p>
          </div>
          <a
            href="/api/invoices.csv"
            download
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-2 bg-surface px-3.5 text-[13px] font-medium hover:bg-surface-2"
          >
            <IconDownload /> Export CSV
          </a>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Invoices" value={String(summary.count)} />
          <Tile
            label="Total payable"
            value={summary.totals.length ? summary.totals.map(([c, t]) => money(t, c)).join(" + ") : "—"}
            small={summary.totals.length > 1}
          />
          <Tile label="Due within 7 days" value={String(summary.soon)} accent={summary.soon > 0} />
          <Tile label="Overdue" value={String(summary.overdue)} accent={summary.overdue > 0} />
        </div>

        <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead>
              <tr className="stitch-b text-[11px] uppercase tracking-[0.12em] text-ink-3">
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-3 py-3 font-semibold">Invoice #</th>
                <th className="px-3 py-3 font-semibold">Issued</th>
                <th className="px-3 py-3 font-semibold">Due</th>
                <th className="px-3 py-3 font-semibold text-right">Items</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoices.loading && !invoices.data && (
                <tr>
                  <td colSpan={6} className="py-14 text-center text-ink-3">
                    <Spinner className="inline" />
                  </td>
                </tr>
              )}
              {invoices.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-14 text-center text-ink-3">
                    <IconReceipt className="mx-auto mb-2" width={24} height={24} />
                    No invoices yet — simulate an incoming email or load the demo inbox.
                  </td>
                </tr>
              )}
              {invoices.data?.map((inv) => {
                const due = dueLabel(inv.dueDate);
                const isOpen = open === inv.id;
                return (
                  <Fragment key={inv.id}>
                    <tr
                      className={cx(
                        "stitch-b cursor-pointer transition-colors hover:bg-paper-2/60",
                        due.tone === "overdue" && "bg-thread-soft/40",
                        due.tone === "soon" && "bg-gold/[0.07]",
                      )}
                      onClick={() => setOpen(isOpen ? null : inv.id)}
                      aria-expanded={isOpen}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold">{inv.vendor}</div>
                        <button
                          onClick={(ev) => {
                            ev.stopPropagation();
                            openEmail(inv.emailId);
                          }}
                          className="text-[11.5px] text-ink-3 underline decoration-dashed underline-offset-4 hover:text-olive"
                        >
                          source email
                        </button>
                      </td>
                      <td className="px-3 py-3 font-mono text-[12.5px]">{inv.invoiceNumber}</td>
                      <td className="px-3 py-3 text-ink-2">{shortDate(inv.issueDate)}</td>
                      <td className="px-3 py-3">
                        <div className="text-ink-2">{shortDate(inv.dueDate)}</div>
                        <span
                          className={cx(
                            "mt-0.5 inline-block rounded px-1.5 text-[10.5px] font-semibold uppercase tracking-wider",
                            due.tone === "overdue" && "bg-thread text-paper",
                            due.tone === "soon" && "bg-gold/20 text-gold",
                            (due.tone === "ok" || due.tone === "none") && "text-ink-3",
                          )}
                        >
                          {due.text}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-ink-2">{inv.lineItems.length}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{money(inv.amount, inv.currency)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="stitch-b bg-paper/60">
                        <td colSpan={6} className="px-4 py-3">
                          {inv.lineItems.length === 0 ? (
                            <span className="text-ink-3">No line items listed.</span>
                          ) : (
                            <table className="w-full text-[12.5px]">
                              <tbody>
                                {inv.lineItems.map((li, i) => (
                                  <tr key={i}>
                                    <td className="py-1 text-ink-2">{li.description}</td>
                                    <td className="py-1 text-right font-mono text-ink-3">
                                      {li.quantity} × {li.unitPrice.toFixed(2)}
                                    </td>
                                    <td className="w-32 py-1 text-right font-mono">{li.amount.toFixed(2)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, accent, small }: { label: string; value: string; accent?: boolean; small?: boolean }) {
  return (
    <div className={cx("rounded-xl border bg-surface px-4 py-3.5", accent ? "border-thread/50" : "border-line")}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">{label}</div>
      <div className={cx("font-display mt-1 font-semibold tabular-nums", small ? "text-lg" : "text-[28px] leading-tight", accent && "text-thread")}>{value}</div>
    </div>
  );
}
