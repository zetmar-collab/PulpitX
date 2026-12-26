import { useState } from "react";
import { getAutostart, setAutostart } from "../desktop";
import { errorText } from "../errors";
import { PREMIUM_LIMIT } from "../storage";
import { POST_LIMIT } from "../spell/text";

type Props = {
  desktop: boolean;
  limit: number;
  tray: boolean;
  onLimit: (limit: number) => void;
  onTray: (on: boolean) => void;
  onError: (message: string) => void;
};

export function SettingsPanel({ desktop, limit, tray, onLimit, onTray, onError }: Props) {
  // null = jeszcze nie wiadomo; prawdą jest ustawienie systemu, nie zapis programu.
  const [autostart, setAuto] = useState<boolean | null>(null);

  async function load() {
    try {
      setAuto(await getAutostart());
    } catch (error) {
      onError(errorText(error, "Nie udało się sprawdzić autostartu."));
    }
  }

  async function toggle(enabled: boolean) {
    try {
      await setAutostart(enabled);
      setAuto(enabled);
    } catch (error) {
      onError(errorText(error, "Nie udało się zmienić autostartu."));
    }
  }

  return (
    <details
      className="panel"
      onToggle={(event) => {
        if (desktop && event.currentTarget.open) void load();
      }}
    >
      <summary>Ustawienia</summary>
      <div className="settings">
        <label className="check">
          <input
            type="checkbox"
            checked={limit === PREMIUM_LIMIT}
            onChange={(event) => onLimit(event.target.checked ? PREMIUM_LIMIT : POST_LIMIT)}
          />
          Mam konto Premium (limit 25 000 znaków zamiast 280)
        </label>
        {desktop && (
          <>
            <label className="check">
              <input type="checkbox" checked={tray} onChange={(event) => onTray(event.target.checked)} />
              Po zamknięciu okna działaj dalej w zasobniku, żeby przypomnienia przychodziły
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={autostart ?? false}
                disabled={autostart === null}
                onChange={(event) => void toggle(event.target.checked)}
              />
              Uruchamiaj w zasobniku razem z systemem
            </label>
          </>
        )}
      </div>
    </details>
  );
}
