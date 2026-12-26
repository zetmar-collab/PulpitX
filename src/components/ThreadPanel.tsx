import { postLength } from "../spell/text";
import { postsLabel } from "../thread";

type Props = {
  parts: string[];
  /** Które posty są już wstawione do X. */
  inserted: boolean[];
  limit: number;
  numbering: boolean;
  desktop: boolean;
  onNumbering: (value: boolean) => void;
  onCopy: (text: string, label: string) => void;
  onInsert: (index: number) => void;
  onRestart: () => void;
};

export function ThreadPanel({ parts, inserted, limit, numbering, desktop, onNumbering, onCopy, onInsert, onRestart }: Props) {
  const next = inserted.indexOf(false);
  const started = inserted.includes(true);
  return (
    <section className="thread" aria-label="Wątek">
      <div className="thread-head">
        <h2>Wątek: {postsLabel(parts.length)}</h2>
        <label className="check">
          <input type="checkbox" checked={numbering} onChange={(event) => onNumbering(event.target.checked)} />
          Numeracja 1/n
        </label>
      </div>
      <p className="quiet">Linia z samym „---” wymusza podział w tym miejscu.</p>
      {desktop && parts.length > 1 && (
        <div className="actions">
          {next >= 0 && (
            <button type="button" className="primary" onClick={() => onInsert(next)}>
              {started ? "Wstaw następny" : "Wstaw pierwszy"} ({next + 1} z {parts.length})
            </button>
          )}
          {next < 0 && <p className="quiet">Cały wątek jest w X. Sprawdź go i opublikuj sam.</p>}
          {started && (
            <button type="button" onClick={onRestart}>
              Zacznij od nowa
            </button>
          )}
        </div>
      )}
      {parts.length === 0 ? (
        <p className="quiet">Napisz tekst, a podzielę go na posty.</p>
      ) : (
        <ol className="thread-parts">
          {parts.map((part, index) => {
            const length = postLength(part);
            return (
              <li key={`${index}:${part.slice(0, 24)}`} className={inserted[index] ? "done" : ""}>
                <p className="part-text">{part}</p>
                <div className="part-row">
                  <span className={length > limit ? "count hot" : "count"}>
                    {length} / {limit}
                    {inserted[index] ? " · wstawiony" : ""}
                  </span>
                  <span>
                    <button
                      type="button"
                      aria-label={`Kopiuj post ${index + 1}`}
                      onClick={() => onCopy(part, `Skopiowano post ${index + 1}.`)}
                    >
                      Kopiuj
                    </button>
                    {desktop && (
                      <button type="button" aria-label={`Wstaw do X post ${index + 1}`} onClick={() => onInsert(index)}>
                        Wstaw do X
                      </button>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
