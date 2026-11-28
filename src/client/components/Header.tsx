import { ENGINE_LABELS, type AppStatus } from "../../shared/types";
import { shortModel } from "../lib/format";
import type { View } from "../lib/hooks";
import { IconChart, IconCheck, IconInbox, IconMoon, IconPaste, IconPlus, IconReceipt, IconRefresh, IconSun, Logo } from "./Icons";
import { Button, cx } from "./ui";

const NAV: { view: View; label: string; icon: typeof IconInbox }[] = [
  { view: "inbox", label: "Inbox", icon: IconInbox },
  { view: "approvals", label: "Approve & send", icon: IconCheck },
  { view: "invoices", label: "Invoices", icon: IconReceipt },
  { view: "dashboard", label: "Dashboard", icon: IconChart },
];

interface Props {
  view: View;
  navigate: (v: View) => void;
  status: AppStatus | null;
  pendingCount: number;
  dark: boolean;
  onToggleTheme: () => void;
  onSimulate: () => void;
  onPaste: () => void;
  onReset: () => void;
  busy: null | "simulate" | "reset";
}

export function Header(p: Props) {
  return (
    <header className="stitch-b bg-surface/80 backdrop-blur supports-[backdrop-filter]:bg-surface/70">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 md:px-6">
        <a href="#/inbox" className="flex items-center gap-2.5 shrink-0">
          <Logo />
          <div className="leading-none">
            <div className="font-display text-[19px] italic font-semibold tracking-tight">Olive &amp; Thread</div>
            <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-3">Inbox agent</div>
          </div>
        </a>

        <nav className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto md:order-none md:w-auto" aria-label="Main">
          {NAV.map(({ view, label, icon: Icon }) => (
            <button
              key={view}
              onClick={() => p.navigate(view)}
              aria-current={p.view === view ? "page" : undefined}
              className={cx(
                "relative inline-flex items-center gap-1.5 rounded-lg px-3 h-8 text-[13px] font-medium whitespace-nowrap transition-colors",
                p.view === view ? "bg-olive-soft text-ink" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
              )}
            >
              <Icon width={15} height={15} />
              {label}
              {view === "approvals" && p.pendingCount > 0 && (
                <span className="ml-0.5 rounded-full bg-thread px-1.5 text-[10.5px] font-semibold leading-[17px] text-paper tabular-nums">{p.pendingCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {p.status &&
            (p.status.demoMode ? (
              <span
                className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-dashed border-gold/60 bg-gold/10 px-2.5 py-1 text-[11.5px] font-medium text-gold"
                title={p.status.engineNote ?? "No AI engine configured: a deterministic rule-based planner drives the same tools offline."}
              >
                <span className="size-1.5 rounded-full bg-gold" />
                {p.status.engineNote ? "Demo mode — today's free AI quota is used up" : "Demo mode — add an API key for real AI"}
              </span>
            ) : (
              <span
                className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-line-2 px-2.5 py-1 text-[11.5px] text-ink-2"
                title={p.status.aiBudget ? `Free quota today: ${p.status.aiBudget.calls}/${p.status.aiBudget.callCap} calls, ~${p.status.aiBudget.neurons}/${p.status.aiBudget.neuronCap} neurons` : undefined}
              >
                <span className="size-1.5 rounded-full bg-olive-2" />
                <span>{ENGINE_LABELS[p.status.provider]}</span>
                <span className="text-ink-3">·</span>
                <span className="font-mono">{shortModel(p.status.model)}</span>
              </span>
            ))}
          {p.status?.demoMode && (
            <span className="lg:hidden whitespace-nowrap rounded-full border border-dashed border-gold/60 bg-gold/10 px-2 py-0.5 text-[11px] font-medium text-gold">Demo mode</span>
          )}
          <span className="hidden sm:contents">
            <Button variant="ghost" icon={<IconRefresh />} onClick={p.onReset} busy={p.busy === "reset"} title="Clear the inbox and re-run the agent on the demo emails">
              <span className="hidden xl:inline">Reset demo</span>
            </Button>
          </span>
          <Button variant="outline" icon={<IconPaste />} onClick={p.onPaste}>
            <span className="hidden sm:inline">Paste email</span>
          </Button>
          <Button variant="primary" icon={<IconPlus />} onClick={p.onSimulate} busy={p.busy === "simulate"}>
            Simulate incoming
          </Button>
          <Button variant="ghost" onClick={p.onToggleTheme} aria-label={p.dark ? "Switch to light theme" : "Switch to dark theme"} className="px-2">
            {p.dark ? <IconSun /> : <IconMoon />}
          </Button>
        </div>
      </div>
    </header>
  );
}
