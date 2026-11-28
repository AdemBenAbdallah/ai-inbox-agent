import { IconX } from "./Icons";
import { cx } from "./ui";

export interface Toast {
  id: string;
  tone: "ok" | "warn" | "error";
  title: string;
  body?: string;
}

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            "rise pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-surface px-4 py-3 shadow-[0_12px_32px_-12px_rgba(30,33,24,.35)]",
            t.tone === "ok" && "border-line-2",
            t.tone === "warn" && "border-thread/50",
            t.tone === "error" && "border-thread",
          )}
        >
          <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", t.tone === "ok" ? "bg-olive-2" : "bg-thread")} />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold">{t.title}</div>
            {t.body && <div className="mt-0.5 text-[12.5px] text-ink-2">{t.body}</div>}
          </div>
          <button onClick={() => onDismiss(t.id)} className="text-ink-3 hover:text-ink" aria-label="Dismiss">
            <IconX width={14} height={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
