import { useState } from "react";
import type { DraftStatus } from "../../shared/types";
import { api } from "../lib/api";
import { relativeTime } from "../lib/format";
import { useAsync } from "../lib/hooks";
import { DraftEditor } from "./DraftEditor";
import { IconCheck, IconFlag } from "./Icons";
import type { Toast } from "./Toasts";
import { CategoryTag, Spinner, cx } from "./ui";

const TABS: { status: DraftStatus; label: string }[] = [
  { status: "pending", label: "Waiting" },
  { status: "sent", label: "Sent" },
  { status: "rejected", label: "Rejected" },
];

export function ApprovalsView({
  version,
  onChanged,
  toast,
  openEmail,
  resendEnabled,
}: {
  version: number;
  onChanged: () => void;
  toast: (t: Omit<Toast, "id">) => void;
  openEmail: (id: string) => void;
  resendEnabled: boolean;
}) {
  const [tab, setTab] = useState<DraftStatus>("pending");
  const drafts = useAsync(() => api.drafts(tab), [tab, version]);

  return (
    <div className="h-full overflow-y-auto scroll-thin">
      <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[34px] leading-none font-semibold tracking-tight">Approve &amp; send</h1>
            <p className="mt-2 max-w-xl text-[14px] text-ink-2">
              The agent never emails customers on its own. Every reply waits here for you to edit, approve or reject.
              {resendEnabled ? " Approved replies are sent through Resend." : " Without RESEND_API_KEY, approved replies are logged instead of sent."}
            </p>
          </div>
          <div className="flex rounded-lg border border-line-2 bg-surface p-0.5" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.status}
                role="tab"
                aria-selected={tab === t.status}
                onClick={() => setTab(t.status)}
                className={cx("rounded-md px-3 h-7 text-[12.5px] font-medium", tab === t.status ? "bg-ink text-paper" : "text-ink-2 hover:text-ink")}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-7 space-y-6">
          {drafts.loading && !drafts.data && (
            <div className="flex justify-center py-16 text-ink-3">
              <Spinner />
            </div>
          )}
          {drafts.data?.length === 0 && (
            <div className="rounded-xl border border-dashed border-line-2 px-6 py-14 text-center">
              <IconCheck className="mx-auto text-olive" width={26} height={26} />
              <div className="font-display mt-3 text-xl italic">{tab === "pending" ? "All caught up." : `No ${tab} drafts yet.`}</div>
              <p className="mt-1 text-[13px] text-ink-3">{tab === "pending" ? "New drafts appear here as emails arrive." : ""}</p>
            </div>
          )}
          {drafts.data?.map((d, i) => (
            <article key={d.id} className="rise grid gap-4 lg:grid-cols-[240px_1fr]" style={{ animationDelay: `${i * 40}ms` }}>
              <div className="lg:pt-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <CategoryTag category={d.category ?? null} />
                  {d.escalated && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-thread">
                      <IconFlag width={12} height={12} /> Escalated
                    </span>
                  )}
                </div>
                <div className="mt-2 text-[14px] font-semibold">{d.fromName}</div>
                <div className="mt-0.5 text-[13px] text-ink-2">{d.emailSubject}</div>
                <div className="mt-1 text-[11.5px] text-ink-3">drafted {relativeTime(d.createdAt) === "just now" ? "just now" : `${relativeTime(d.createdAt)} ago`}</div>
                <button onClick={() => openEmail(d.emailId)} className="mt-2 text-[12px] font-medium text-olive underline decoration-dashed underline-offset-4 hover:text-olive-2">
                  Open email &amp; agent trace →
                </button>
              </div>
              <DraftEditor draft={d} compact toast={toast} onChanged={() => { drafts.reload(); onChanged(); }} />
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
