const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("pl-PL", { hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "short" });

export const formatDate = (time: number): string => dateFormat.format(new Date(time));
export const formatTime = (time: number): string => timeFormat.format(new Date(time));
export const formatDay = (date: Date): string => dayFormat.format(date);

export function preview(text: string, max = 84): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "(sama grafika)";
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Wartość dla <input type="datetime-local"> w czasie lokalnym. */
export function localInputValue(time: number): string {
  const d = new Date(time);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
