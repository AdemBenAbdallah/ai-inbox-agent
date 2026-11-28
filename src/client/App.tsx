import { useCallback, useEffect, useMemo, useState } from "react";
import { CATEGORY_LABELS, type EmailDetail, type EmailListItem } from "../shared/types";
import { ApprovalsView } from "./components/ApprovalsView";
import { DashboardView } from "./components/DashboardView";
import { Header } from "./components/Header";
import { InboxView } from "./components/InboxView";
import { InvoicesView } from "./components/InvoicesView";
import { PasteEmailDialog } from "./components/PasteEmailDialog";
import { Toasts, type Toast } from "./components/Toasts";
import { api } from "./lib/api";
import { useAsync, useHashRoute, useTheme } from "./lib/hooks";

export function App() {
  const { view, id, navigate } = useHashRoute();
  const theme = useTheme();
  const status = useAsync(api.status, []);
  const [emails, setEmails] = useState<EmailListItem[] | null>(null);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<null | "simulate" | "reset">(null);
  const [pasteOpen, setPasteOpen] = useState(false);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const tid = Math.random().toString(36).slice(2);
    setToasts((ts) => [...ts, { ...t, id: tid }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== tid)), 5200);
  }, []);

  const loadEmails = useCallback(async () => {
    try {
      setEmails(await api.emails());
    } catch (e) {
      toast({ tone: "error", title: "Could not load inbox", body: (e as Error).message });
    }
  }, [toast]);

  const refreshAll = useCallback(() => {
    void loadEmails();
    setVersion((v) => v + 1);
  }, [loadEmails]);

  useEffect(() => {
    void loadEmails();
    // Poll so emails arriving via the webhook / Email Worker show up on their own.
    const t = setInterval(() => void loadEmails(), 12_000);
    return () => clearInterval(t);
  }, [loadEmails]);

  const announce = useCallback(
    (e: EmailDetail, how: string) => {
      setFresh((s) => new Set(s).add(e.id));
      const label = e.category ? CATEGORY_LABELS[e.category] : "unlabeled";
      toast({
        tone: e.status === "failed" ? "error" : e.escalated ? "warn" : "ok",
        title: `${how}: ${e.fromName}`,
        body:
          e.status === "failed"
            ? `Agent failed — ${e.error ?? "unknown error"}`
            : `Labeled ${label} · ${e.steps.length} tool call${e.steps.length === 1 ? "" : "s"}${e.draft ? " · reply drafted" : ""}${e.invoice ? " · invoice saved" : ""}${e.escalated ? " · escalated" : ""}`,
      });
      refreshAll();
      navigate("inbox", e.id);
    },
    [navigate, refreshAll, toast],
  );

  const simulate = useCallback(async () => {
    setBusy("simulate");
    try {
      announce(await api.simulate(), "New email");
    } catch (e) {
      toast({ tone: "error", title: "Simulation failed", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }, [announce, toast]);

  const resetDemo = useCallback(async () => {
    setBusy("reset");
    try {
      const r = await api.resetDemo();
      toast({ tone: "ok", title: "Demo inbox loaded", body: `The agent processed ${r.processed} emails.` });
      setFresh(new Set());
      refreshAll();
      navigate("inbox");
    } catch (e) {
      toast({ tone: "error", title: "Could not load demo inbox", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }, [navigate, refreshAll, toast]);

  const pendingCount = useMemo(() => emails?.filter((e) => e.draftStatus === "pending").length ?? 0, [emails]);

  return (
    <div className="flex h-full flex-col">
      <Header
        view={view}
        navigate={navigate}
        status={status.data}
        pendingCount={pendingCount}
        dark={theme.dark}
        onToggleTheme={theme.toggle}
        onSimulate={simulate}
        onPaste={() => setPasteOpen(true)}
        onReset={resetDemo}
        busy={busy}
      />
      <main className="min-h-0 flex-1">
        {view === "inbox" && (
          <InboxView
            emails={emails}
            selectedId={id}
            onSelect={(eid) => navigate("inbox", eid)}
            onBack={() => navigate("inbox")}
            fresh={fresh}
            version={version}
            onChanged={refreshAll}
            onResetDemo={resetDemo}
            resetting={busy === "reset"}
            onSimulate={simulate}
            toast={toast}
          />
        )}
        {view === "approvals" && <ApprovalsView version={version} onChanged={refreshAll} toast={toast} openEmail={(eid) => navigate("inbox", eid)} resendEnabled={status.data?.resendEnabled ?? false} />}
        {view === "invoices" && <InvoicesView version={version} openEmail={(eid) => navigate("inbox", eid)} />}
        {view === "dashboard" && <DashboardView version={version} status={status.data} />}
      </main>
      <PasteEmailDialog
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onIngested={(e) => {
          setPasteOpen(false);
          announce(e, "Pasted email");
        }}
      />
      <Toasts toasts={toasts} onDismiss={(tid) => setToasts((ts) => ts.filter((t) => t.id !== tid))} />
    </div>
  );
}
