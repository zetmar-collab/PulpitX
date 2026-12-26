import { useState } from "react";
import { allTags, cleanTags, filterDrafts, type Draft } from "../storage";
import { formatDate, preview } from "./format";

type Props = {
  drafts: Draft[];
  activeId: string | null;
  onLoad: (draft: Draft) => void;
  onDelete: (draft: Draft) => void;
  onChange: (draft: Draft) => void;
};

export function DraftsPanel({ drafts, activeId, onLoad, onDelete, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  if (drafts.length === 0) return null;

  const tags = allTags(drafts);
  // Etykieta mogła zniknąć razem z ostatnim szkicem, który ją miał.
  const activeTag = tag && tags.includes(tag) ? tag : null;
  const shown = filterDrafts(drafts, query, activeTag);

  return (
    <details className="panel" open>
      <summary>Szkice ({drafts.length})</summary>
      {drafts.length > 3 && (
        <div className="inline-form">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Szukaj w szkicach"
            aria-label="Szukaj w szkicach"
          />
        </div>
      )}
      {tags.length > 0 && (
        <div className="lang" role="group" aria-label="Filtr etykiet">
          {tags.map((item) => (
            <button
              key={item}
              type="button"
              className={item === activeTag ? "on" : ""}
              aria-pressed={item === activeTag}
              onClick={() => setTag(item === activeTag ? null : item)}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="quiet">Żaden szkic nie pasuje.</p>}
      <ul className="list">
        {shown.map((draft) => {
          const name = preview(draft.text, 30);
          return (
            <li key={draft.id} className={draft.id === activeId ? "active" : ""}>
              <button type="button" className="draft" onClick={() => onLoad(draft)}>
                <span>{preview(draft.text)}</span>
                <small>
                  {formatDate(draft.updatedAt)}
                  {draft.id === activeId ? " · edytowany" : ""}
                  {draft.auto ? " · zapisany automatycznie" : ""}
                  {draft.images ? ` · grafiki: ${draft.images.length}` : ""}
                  {draft.tags ? ` · ${draft.tags.join(", ")}` : ""}
                </small>
              </button>
              <div className="row-actions">
                <button
                  type="button"
                  aria-pressed={draft.pinned ?? false}
                  aria-label={`Przypnij szkic: ${name}`}
                  onClick={() => onChange({ ...draft, pinned: draft.pinned ? undefined : true })}
                >
                  {draft.pinned ? "Odepnij" : "Przypnij"}
                </button>
                <button
                  type="button"
                  aria-expanded={editing?.id === draft.id}
                  aria-label={`Etykiety szkicu: ${name}`}
                  onClick={() =>
                    setEditing(editing?.id === draft.id ? null : { id: draft.id, value: (draft.tags ?? []).join(", ") })
                  }
                >
                  Etykiety
                </button>
                <button type="button" onClick={() => onDelete(draft)} aria-label={`Usuń szkic: ${name}`}>
                  Usuń
                </button>
              </div>
              {editing?.id === draft.id && (
                <form
                  className="inline-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = cleanTags(editing.value.split(","));
                    onChange({ ...draft, tags: next.length > 0 ? next : undefined });
                    setEditing(null);
                  }}
                >
                  <input
                    autoFocus
                    value={editing.value}
                    onChange={(event) => setEditing({ id: draft.id, value: event.target.value })}
                    placeholder="np. praca, pomysł"
                    aria-label="Etykiety po przecinku"
                  />
                  <button type="submit">Zapisz etykiety</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
