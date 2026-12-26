import { useRef, useState } from "react";
import { listAutoBackups, openAutoBackups, readAutoBackup } from "../desktop";
import { errorText } from "../errors";

type Props = {
  desktop: boolean;
  onExport: () => void;
  onImport: (file: File) => void;
  /** Wczytuje treść kopii automatycznej (tak samo jak plik, bez kasowania). */
  onRestore: (json: string) => void;
  onError: (message: string) => void;
};

export function BackupPanel({ desktop, onExport, onImport, onRestore, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [days, setDays] = useState<string[]>([]);

  async function refresh() {
    try {
      setDays(await listAutoBackups());
    } catch (error) {
      onError(errorText(error, "Nie udało się odczytać listy kopii."));
    }
  }

  async function restore(day: string) {
    try {
      onRestore(await readAutoBackup(day));
    } catch (error) {
      onError(errorText(error, "Nie udało się odczytać kopii."));
    }
  }

  return (
    <details
      className="panel"
      onToggle={(event) => {
        if (desktop && event.currentTarget.open) void refresh();
      }}
    >
      <summary>Kopia zapasowa</summary>
      <p className="quiet">
        Szkice, słownik, szablony i przypomnienia w jednym pliku JSON. Wczytanie kopii niczego nie kasuje, tylko dopisuje brakujące rzeczy.
      </p>
      <div className="actions">
        <button type="button" onClick={onExport}>
          Zapisz kopię
        </button>
        <button type="button" onClick={() => input.current?.click()}>
          Wczytaj kopię
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          aria-label="Plik kopii"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onImport(file);
          }}
        />
      </div>
      {desktop && (
        <>
          <p className="quiet">Program sam zapisuje kopię każdego dnia i trzyma ostatnie 7.</p>
          {days.length > 0 && (
            <ul className="list">
              {days.map((day) => (
                <li key={day}>
                  <span className="grow">{day}</span>
                  <button type="button" aria-label={`Przywróć kopię z ${day}`} onClick={() => void restore(day)}>
                    Przywróć
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => void openAutoBackups().catch((error: unknown) => onError(errorText(error, "Nie udało się otworzyć folderu.")))}
          >
            Otwórz folder kopii
          </button>
        </>
      )}
    </details>
  );
}
