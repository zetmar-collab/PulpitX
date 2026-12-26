import { useEffect, useState } from "react";
import { aiDeleteKey, aiHasKey, aiOllamaModels, aiRun, aiSaveKey, type AiAction } from "../desktop";
import { errorText } from "../errors";
import { postLength } from "../spell/text";
import type { AiProvider, AiSettings } from "../storage";

type Props = {
  settings: AiSettings;
  text: string;
  limit: number;
  onSettings: (settings: AiSettings) => void;
  onReplace: (text: string) => void;
  onCopy: (text: string) => void;
};

const PROVIDERS: { id: AiProvider; label: string }[] = [
  { id: "off", label: "Wyłączony" },
  { id: "ollama", label: "Ollama (lokalnie)" },
  { id: "claude", label: "Claude (własny klucz)" },
];

const ACTIONS: { id: AiAction; label: string }[] = [
  { id: "shorten", label: "Skróć" },
  { id: "hooks", label: "Pierwsze zdania" },
  { id: "polish", label: "Popraw język" },
];

/** Ollama ma też modele „cloud”, które liczą na jej serwerach, a nie na tym komputerze. */
const isCloud = (model: string) => /[:-]cloud$/i.test(model);

export function AiPanel({ settings, text, limit, onSettings, onReplace, onCopy }: Props) {
  const { provider, ollamaModel } = settings;
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ action: AiAction; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const fail = (reason: unknown) => {
      if (alive) setError(errorText(reason, "Asystent jest niedostępny."));
    };
    if (provider === "claude") {
      aiHasKey().then((has) => alive && setHasKey(has), fail);
    } else if (provider === "ollama") {
      aiOllamaModels().then((list) => alive && setModels(list), fail);
    }
    return () => {
      alive = false;
    };
  }, [provider, attempt]);

  const model = models.includes(ollamaModel) ? ollamaModel : (models.find((name) => !isCloud(name)) ?? "");
  const ready = provider === "claude" ? hasKey === true : provider === "ollama" && model !== "";

  async function changeKey(change: () => Promise<void>, has: boolean) {
    setError("");
    try {
      await change();
      setHasKey(has);
      setKey("");
    } catch (reason) {
      setError(errorText(reason, "Nie udało się zmienić klucza."));
    }
  }

  async function run(action: AiAction) {
    if (provider === "off") return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult({ action, text: await aiRun({ provider, model, action, text, limit }) });
    } catch (reason) {
      setError(errorText(reason, "Asystent nie odpowiedział."));
    } finally {
      setBusy(false);
    }
  }

  const lines = result?.action === "hooks" ? result.text.split("\n").map((l) => l.trim()).filter(Boolean) : [];

  return (
    <details className="panel">
      <summary>Asystent AI</summary>
      <div className="lang" role="group" aria-label="Asystent">
        {PROVIDERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === provider ? "on" : ""}
            aria-pressed={item.id === provider}
            onClick={() => {
              setError("");
              setResult(null);
              onSettings({ ...settings, provider: item.id });
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {provider === "off" && <p className="quiet">Asystent jest wyłączony i nic nie wysyła. Korekta działa bez niego.</p>}

      {provider === "ollama" && (
        <>
          {isCloud(model) ? (
            <p className="status bad">Ten model działa w chmurze Ollama. Po kliknięciu przycisku treść posta opuści komputer.</p>
          ) : (
            <p className="quiet">Tekst zostaje na tym komputerze. Potrzebny jest program Ollama z pobranym modelem.</p>
          )}
          {models.length > 0 ? (
            <label className="check">
              Model
              <select value={model} onChange={(event) => onSettings({ ...settings, ollamaModel: event.target.value })}>
                {model === "" && <option value="">Wybierz model</option>}
                {models.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          ) : (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              Poszukaj modeli ponownie
            </button>
          )}
        </>
      )}

      {provider === "claude" && (
        <>
          <p className="quiet">
            Po kliknięciu przycisku treść posta trafia do Anthropic, a zużycie obciąża Twoje konto API. Model wymaga
            przechowywania danych przez 30 dni. Klucz leży w magazynie haseł systemu, poza plikami i kopiami programu.
          </p>
          {hasKey === false && (
            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                void changeKey(() => aiSaveKey(key), true);
              }}
            >
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="sk-ant-…"
                aria-label="Klucz Claude API"
              />
              <button type="submit" disabled={!key.trim()}>
                Zapisz klucz
              </button>
            </form>
          )}
          {hasKey && (
            <button type="button" className="ghost" onClick={() => void changeKey(aiDeleteKey, false)}>
              Usuń zapisany klucz
            </button>
          )}
        </>
      )}

      {provider !== "off" && (
        <div className="actions">
          {ACTIONS.map((item) => (
            <button key={item.id} type="button" disabled={!ready || busy || !text.trim()} onClick={() => void run(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      <p className={error ? "status bad" : "status"} role="status">
        {busy ? "Asystent pracuje…" : error}
      </p>

      {result && result.action !== "hooks" && (
        <div className="ai-result">
          <p className="part-text">{result.text}</p>
          <div className="part-row">
            <span className={postLength(result.text) > limit ? "count hot" : "count"}>
              {postLength(result.text)} / {limit}
            </span>
            <span>
              <button type="button" onClick={() => onReplace(result.text)}>
                Użyj zamiast tekstu
              </button>
              <button type="button" onClick={() => onCopy(result.text)}>
                Kopiuj wynik
              </button>
            </span>
          </div>
        </div>
      )}
      {lines.length > 0 && (
        <ul className="list">
          {lines.map((line, i) => (
            <li key={i}>
              <span className="grow">{line}</span>
              <button type="button" aria-label={`Wstaw na początek: ${line}`} onClick={() => onReplace(`${line}\n\n${text}`)}>
                Wstaw na początek
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
