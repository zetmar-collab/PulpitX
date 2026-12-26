import { useState } from "react";
import type { Snippet } from "../storage";
import { preview } from "./format";

// --- Szablony ---

export function SnippetsPanel({
  snippets,
  selection,
  onInsert,
  onAdd,
  onDelete,
}: {
  snippets: Snippet[];
  selection: string;
  onInsert: (snippet: Snippet) => void;
  onAdd: (text: string) => void;
  onDelete: (snippet: Snippet) => void;
}) {
  const [draft, setDraft] = useState("");
  return (
    <details className="panel">
      <summary>Szablony i hashtagi ({snippets.length})</summary>
      <p className="quiet">Kliknij szablon, aby wstawić go w miejscu kursora.</p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          onAdd(draft);
          setDraft("");
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="np. #AI #nowości albo podpis"
          aria-label="Nowy szablon"
        />
        <button type="submit">Dodaj</button>
      </form>
      {selection.trim() && (
        <button type="button" className="ghost" onClick={() => onAdd(selection)}>
          Zapisz zaznaczenie jako szablon
        </button>
      )}
      {snippets.length > 0 && (
        <ul className="list">
          {snippets.map((snippet) => (
            <li key={snippet.id}>
              <button type="button" className="draft" onClick={() => onInsert(snippet)}>
                <span>{preview(snippet.text, 60)}</span>
              </button>
              <button type="button" onClick={() => onDelete(snippet)} aria-label={`Usuń szablon: ${preview(snippet.text, 30)}`}>
                Usuń
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

// --- Własny słownik ---

export function PersonalPanel({ words, onForget }: { words: string[]; onForget: (word: string) => void }) {
  if (words.length === 0) return null;
  return (
    <details className="panel">
      <summary>Twój słownik ({words.length})</summary>
      <ul className="chips">
        {words.map((word) => (
          <li key={word}>
            <span>{word}</span>
            <button type="button" onClick={() => onForget(word)} aria-label={`Usuń słowo ${word}`}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
