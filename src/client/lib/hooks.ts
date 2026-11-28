import { useCallback, useEffect, useState } from "react";

export type View = "inbox" | "approvals" | "invoices" | "dashboard";
const VIEWS: View[] = ["inbox", "approvals", "invoices", "dashboard"];

function readHash(): { view: View; id: string | null } {
  const [, v, id] = window.location.hash.split("/");
  return { view: VIEWS.includes(v as View) ? (v as View) : "inbox", id: id || null };
}

/** Tiny hash router: #/inbox/<emailId>, #/approvals, #/invoices, #/dashboard */
export function useHashRoute() {
  const [route, setRoute] = useState(readHash);
  useEffect(() => {
    const on = () => setRoute(readHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const navigate = useCallback((view: View, id?: string | null) => {
    window.location.hash = `/${view}${id ? `/${id}` : ""}`;
  }, []);
  return { ...route, navigate };
}

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const toggle = useCallback(() => {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("theme", next ? "dark" : "light");
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }, []);
  return { dark, toggle };
}

/** Fetch helper with manual reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fn()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}
