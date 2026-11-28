import { useEffect, useRef, useState, type FormEvent } from "react";
import type { EmailDetail } from "../../shared/types";
import { api } from "../lib/api";
import { IconX } from "./Icons";
import { Button } from "./ui";

const EXAMPLE = `From: Grace Whitfield <grace.w@inbox.example>
To: hello@oliveandthread.example
Subject: Napkins still not here — order OT-10433
Date: ${new Date().toUTCString()}
Content-Type: text/plain; charset=utf-8

Hi there,

I ordered the natural linen napkins (OT-10433) for a dinner party this Friday and the tracking
hasn't updated in a few days. Will they arrive in time? If not, could you send another set express?

Thanks,
Grace`;

/** Paste a raw RFC 822 email (headers + body), as you'd copy from "Show original" in Gmail. */
export function PasteEmailDialog({ open, onClose, onIngested }: { open: boolean; onClose: () => void; onIngested: (e: EmailDetail) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const e = await api.ingestRaw(raw);
      setRaw("");
      onIngested(e);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(680px,calc(100vw-2rem))] rounded-2xl border border-line-2 bg-surface p-0 text-ink shadow-2xl backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]"
    >
      <form onSubmit={submit} className="flex flex-col">
        <div className="stitch-b flex items-start justify-between gap-4 px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold">Paste a raw email</h2>
            <p className="mt-1 text-[12.5px] text-ink-2">Headers + body, e.g. from Gmail’s “Show original”. The agent processes it like any incoming email.</p>
          </div>
          <button type="button" onClick={onClose} className="text-ink-3 hover:text-ink" aria-label="Close">
            <IconX />
          </button>
        </div>
        <div className="px-5 py-4">
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={14}
            required
            placeholder={"From: Jane <jane@example.com>\nSubject: …\n\nBody…"}
            className="scroll-thin w-full resize-y rounded-xl border border-line-2 bg-paper px-3.5 py-3 font-mono text-[12px] leading-relaxed outline-none focus:border-olive-2"
          />
          {error && <p className="mt-2 text-[12.5px] font-medium text-thread">{error}</p>}
        </div>
        <div className="stitch-t flex items-center gap-2 px-5 py-3.5">
          <Button type="button" variant="ghost" onClick={() => setRaw(EXAMPLE)}>
            Use example
          </Button>
          <span className="ml-auto" />
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={raw.trim().length < 10}>
            Run agent
          </Button>
        </div>
      </form>
    </dialog>
  );
}
