import { useEffect, useRef, useState } from "react";
import { HOME_URL, clampSidebar, goHome, openTimeline, setSidebar } from "../desktop";
import { errorText } from "../errors";
import * as store from "../storage";

export type TimelineState = "loading" | "ready" | "error" | "browser";

/** Widok X po prawej i szerokość panelu edytora. */
export function useTimeline(desktop: boolean) {
  const [state, setState] = useState<TimelineState>(desktop ? "loading" : "browser");
  const [error, setError] = useState("");
  const [sidebar, setWidth] = useState(store.loadSidebar);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const latest = useRef(sidebar);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    openTimeline(latest.current)
      .then(() => {
        if (alive) setState("ready");
      })
      .catch((reason: unknown) => {
        if (!alive) return;
        setState("error");
        setError(errorText(reason, "Nie udało się otworzyć X."));
      });
    return () => {
      alive = false;
    };
  }, [desktop]);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  async function home() {
    if (!desktop) {
      window.open(HOME_URL, "_blank", "noopener");
      return;
    }
    setState("loading");
    setError("");
    try {
      await goHome();
      setState("ready");
    } catch (reason) {
      setState("error");
      setError(errorText(reason, "Nie udało się wrócić na stronę główną."));
    }
  }

  function resize(width: number) {
    const next = clampSidebar(width, window.innerWidth);
    latest.current = next;
    setWidth(next);
    if (!desktop || frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      void setSidebar(latest.current).catch(() => {});
    });
  }

  function commit(width: number) {
    const next = clampSidebar(width, window.innerWidth);
    latest.current = next;
    setWidth(next);
    store.saveSidebar(next);
    if (desktop) void setSidebar(next).catch(() => {});
  }

  return { state, error, width: clampSidebar(sidebar, windowWidth), windowWidth, home, resize, commit };
}
