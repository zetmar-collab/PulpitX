import { useState } from "react";
import { suggestTime, weekPlan, weekStart } from "../calendar";
import type { Reminder } from "../storage";
import { formatDate, formatDay, formatTime, localInputValue, preview } from "./format";

type Props = {
  reminders: Reminder[];
  hasText: boolean;
  onAdd: (at: number) => void;
  onLoad: (reminder: Reminder) => void;
  onDelete: (reminder: Reminder) => void;
  onPublished: (reminder: Reminder, published: boolean) => void;
};

/** Przypomnienia i kalendarz tygodnia. To plan dla autora: program niczego nie publikuje. */
export function PlanPanel({ reminders, hasText, onAdd, onLoad, onDelete, onPublished }: Props) {
  const [when, setWhen] = useState(() => localInputValue(Date.now() + 60 * 60 * 1000));
  const [view, setView] = useState<"week" | "list">("week");
  const [offset, setOffset] = useState(0);
  const upcoming = reminders.filter((r) => !r.done).length;
  const now = new Date();
  const today = now.toDateString();
  const days = weekPlan(reminders, weekStart(now.getTime(), offset));
  const sorted = [...reminders].sort((a, b) => Number(a.done) - Number(b.done) || a.at - b.at);

  const item = (reminder: Reminder, label: string) => {
    const name = preview(reminder.text, 30);
    const state = reminder.published ? " · opublikowany" : reminder.done ? " · minęło" : "";
    return (
      <li key={reminder.id} className={reminder.done ? "done" : ""}>
        <button type="button" className="draft" onClick={() => onLoad(reminder)}>
          <span>{preview(reminder.text, 60)}</span>
          <small>
            {label}
            {state}
          </small>
        </button>
        <div className="row-actions">
          <button
            type="button"
            aria-pressed={reminder.published ?? false}
            aria-label={`Opublikowany: ${name}`}
            onClick={() => onPublished(reminder, !reminder.published)}
          >
            {reminder.published ? "Cofnij status" : "Opublikowany"}
          </button>
          <button type="button" onClick={() => onDelete(reminder)} aria-label={`Usuń przypomnienie: ${name}`}>
            Usuń
          </button>
        </div>
      </li>
    );
  };

  return (
    <details className="panel">
      <summary>Kalendarz i przypomnienia ({upcoming})</summary>
      <p className="quiet">Powiadomienie pojawi się o wybranej porze, jeśli Pulpit X będzie wtedy włączony (także w zasobniku).</p>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const at = new Date(when).getTime();
          if (Number.isFinite(at)) onAdd(at);
        }}
      >
        <input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} aria-label="Kiedy przypomnieć" />
        <button type="submit" disabled={!hasText}>
          Zaplanuj ten post
        </button>
      </form>
      <div className="toolbar">
        <div className="lang" role="group" aria-label="Widok planu">
          <button type="button" className={view === "week" ? "on" : ""} aria-pressed={view === "week"} onClick={() => setView("week")}>
            Tydzień
          </button>
          <button type="button" className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>
            Lista
          </button>
        </div>
        {view === "week" && (
          <div className="lang">
            <button type="button" aria-label="Poprzedni tydzień" onClick={() => setOffset(offset - 1)}>
              ‹
            </button>
            <button type="button" onClick={() => setOffset(0)} disabled={offset === 0}>
              Dziś
            </button>
            <button type="button" aria-label="Następny tydzień" onClick={() => setOffset(offset + 1)}>
              ›
            </button>
          </div>
        )}
      </div>
      {view === "week" ? (
        <ol className="week">
          {days.map(({ date, items }) => {
            const isToday = date.toDateString() === today;
            const past = !isToday && date < now;
            return (
              <li key={date.getTime()} className={isToday ? "today" : ""}>
                <div className="part-row">
                  <strong>{formatDay(date)}</strong>
                  {!past && (
                    <button
                      type="button"
                      aria-label={`Wybierz dzień: ${formatDay(date)}`}
                      onClick={() => setWhen(localInputValue(suggestTime(date)))}
                    >
                      +
                    </button>
                  )}
                </div>
                {items.length > 0 && <ul className="list">{items.map((r) => item(r, formatTime(r.at)))}</ul>}
              </li>
            );
          })}
        </ol>
      ) : sorted.length > 0 ? (
        <ul className="list">{sorted.map((r) => item(r, formatDate(r.at)))}</ul>
      ) : (
        <p className="quiet">Nic nie jest zaplanowane.</p>
      )}
    </details>
  );
}
