import { useEffect, useRef, useState } from "react";
import { notify } from "../desktop";
import * as store from "../storage";
import type { Reminder } from "../storage";

const TICK_MS = 15_000;
const LATE_MS = 5 * 60 * 1000;

export function useReminders() {
  const [reminders, setReminders] = useState<Reminder[]>(store.loadReminders);
  const latest = useRef(reminders);
  const fired = useRef(new Set<string>());

  useEffect(() => {
    latest.current = reminders;
  }, [reminders]);

  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      const due = latest.current.filter((r) => !r.done && r.at <= now && !fired.current.has(r.id));
      if (due.length === 0) return;
      for (const reminder of due) {
        fired.current.add(reminder.id);
        const title = now - reminder.at > LATE_MS ? "Przegapione przypomnienie o poście" : "Pora na post";
        // Powiadomienie systemowe może się nie udać, dlatego zostaje też baner w oknie (unseen).
        void notify(title, reminder.text.replace(/\s+/g, " ").slice(0, 140)).catch(() => {});
      }
      const ids = new Set(due.map((r) => r.id));
      setReminders((current) => current.map((r) => (ids.has(r.id) ? { ...r, done: true, unseen: true } : r)));
    };
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const change = (id: string, patch: Partial<Reminder>) =>
    setReminders((current) => current.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return {
    reminders,
    setReminders,
    unseen: reminders.filter((r) => r.unseen),
    add: (at: number, text: string, images: string[]) =>
      setReminders((current) => [...current, { id: store.newId(), at, text, done: false, ...(images.length > 0 ? { images } : {}) }]),
    remove: (id: string) => setReminders((current) => current.filter((r) => r.id !== id)),
    markSeen: (id: string) => change(id, { unseen: undefined }),
    /** Opublikowany post nie potrzebuje już przypomnienia. */
    setPublished: (reminder: Reminder, published: boolean) =>
      change(reminder.id, {
        published: published || undefined,
        unseen: undefined,
        done: published || reminder.at <= Date.now(),
      }),
  };
}
