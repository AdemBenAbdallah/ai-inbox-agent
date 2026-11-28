import { useEffect, useState } from "react";
import type { Draft } from "../../shared/types";
import { api } from "../lib/api";
import { fullDate } from "../lib/format";
import { IconCheck, IconSend, IconX } from "./Icons";
import type { Toast } from "./Toasts";
import { Button, cx } from "./ui";

/** Editable reply draft with the human-in-the-loop actions: save, approve & send, reject. */
export function DraftEditor({
  draft,
  onChanged,
  toast,
  compact,
}: {
  draft: Draft;
  onChanged: (d: Draft) => void;
  toast: (t: Omit<Toast, "id">) => void;
  compact?: boolean;
}) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [busy, setBusy] = useState<null | "save" | "approve" | "reject">(null);

  useEffect(() => {
    setSubject(draft.subject);
    setBody(draft.body);
  }, [draft.id, draft.subject, draft.body]);

  const dirty = subject !== draft.subject || body !== draft.body;
  const pending = draft.status === "pending";

  const act = async (kind: "save" | "approve" | "reject") => {
    setBusy(kind);
    try {
      const patch = dirty ? { subject, body } : {};
      const d =
        kind === "save"
          ? await api.updateDraft(draft.id, patch)
          : kind === "approve"
            ? await api.approveDraft(draft.id, patch)
            : await api.rejectDraft(draft.id);
      onChanged(d);
      toast(
        kind === "save"
          ? { tone: "ok", title: "Draft saved" }
          : kind === "approve"
            ? { tone: "ok", title: `Reply sent to ${d.toEmail}`, body: d.sendResult ?? undefined }
            : { tone: "ok", title: "Draft rejected", body: "Nothing was sent." },
      );
    } catch (e) {
      toast({ tone: "error", title: "Action failed", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={cx("overflow-hidden rounded-xl border bg-surface", pending ? "border-olive-2/60" : "border-line")}>
      <div className="stitch-b flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[12px]">
        <span className="text-ink-3">To</span>
        <span className="font-medium">{draft.toEmail}</span>
        <span className="rounded-full bg-olive-soft px-2 py-[1px] text-[11px] font-medium capitalize text-olive">{draft.tone}</span>
        <span className="ml-auto">
          {draft.status === "pending" && <span className="font-medium text-olive">Awaiting approval</span>}
          {draft.status === "sent" && <span className="font-medium text-ink-2">Sent {draft.decidedAt && fullDate(draft.decidedAt)}</span>}
          {draft.status === "rejected" && <span className="font-medium text-thread">Rejected</span>}
        </span>
      </div>
      <label className="stitch-b flex items-center gap-3 px-4 py-2">
        <span className="text-[12px] text-ink-3">Subject</span>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          disabled={!pending}
          className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] font-medium outline-none disabled:text-ink-2"
        />
      </label>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        disabled={!pending}
        rows={compact ? 9 : 12}
        className="scroll-thin block w-full resize-y bg-transparent px-4 py-3 text-[14px] leading-[1.65] outline-none disabled:text-ink-2"
        aria-label="Reply body"
      />
      {draft.sendResult && <div className="stitch-t px-4 py-2 text-[12px] text-ink-3">{draft.sendResult}</div>}
      {pending && (
        <div className="stitch-t flex flex-wrap items-center gap-2 bg-surface-2/60 px-4 py-2.5">
          <span className="mr-auto text-[11.5px] text-ink-3">{dirty ? "Edited — your changes are sent as-is." : "Review, edit if needed, then approve."}</span>
          {dirty && (
            <Button variant="ghost" icon={<IconCheck />} onClick={() => act("save")} busy={busy === "save"}>
              Save
            </Button>
          )}
          <Button variant="danger" icon={<IconX />} onClick={() => act("reject")} busy={busy === "reject"}>
            Reject
          </Button>
          <Button variant="primary" icon={<IconSend />} onClick={() => act("approve")} busy={busy === "approve"}>
            Approve &amp; send
          </Button>
        </div>
      )}
    </div>
  );
}
