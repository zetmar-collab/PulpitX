import { useEffect, useRef } from "react";
import { autoBackup } from "../desktop";
import { errorText } from "../errors";
import { buildBackup, dayStamp, hasContent, type BackupState } from "../storage";

const FIRST_MS = 5_000;
const EVERY_MS = 60_000;

/**
 * Co minutę zapisuje kopię dnia, jeśli coś się zmieniło. Pusty stan nigdy nie nadpisuje kopii,
 * a po wykryciu uszkodzonego zapisu (`enabled` = false) kopie czekają na decyzję użytkownika.
 */
export function useAutoBackup(state: BackupState, enabled: boolean, onError: (message: string) => void) {
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });

  useEffect(() => {
    if (!enabled) return;
    let saved = "";
    let warned = false;
    const run = () => {
      const current = latest.current;
      const day = dayStamp();
      const key = day + JSON.stringify(current);
      if (key === saved || !hasContent(current)) return;
      autoBackup(JSON.stringify(buildBackup(current), null, 2), day)
        .then(() => {
          saved = key;
          warned = false;
        })
        .catch((error: unknown) => {
          if (!warned) onError(errorText(error, "Nie udało się zapisać kopii automatycznej."));
          warned = true;
        });
    };
    const first = window.setTimeout(run, FIRST_MS);
    const timer = window.setInterval(run, EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [enabled, onError]);
}
