import type { Reminder } from "./storage";

/** Początek tygodnia (poniedziałek, 00:00 czasu lokalnego), przesunięty o `offset` tygodni. */
export function weekStart(time: number, offset = 0): Date {
  const d = new Date(time);
  const day = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + offset * 7);
}

export type DayPlan = { date: Date; items: Reminder[] };

/** Siedem dni tygodnia z zaplanowanymi postami, od najwcześniejszego. */
export function weekPlan(reminders: Reminder[], start: Date): DayPlan[] {
  return Array.from({ length: 7 }, (_, i) => {
    // Przez konstruktor daty, bo doba przy zmianie czasu ma 23 albo 25 godzin.
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const next = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1);
    const items = reminders
      .filter((r) => r.at >= date.getTime() && r.at < next.getTime())
      .sort((a, b) => a.at - b.at);
    return { date, items };
  });
}

/** Proponowana godzina dla dnia: 9:00, a gdy już minęła, za godzinę. */
export function suggestTime(date: Date, now = Date.now()): number {
  const nine = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9).getTime();
  return nine > now ? nine : now + 60 * 60 * 1000;
}
