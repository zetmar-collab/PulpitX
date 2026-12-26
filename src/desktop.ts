import type { Media } from "./images";
import { invoke, isTauri } from "@tauri-apps/api/core";

export const HOME_URL = "https://x.com/home";
export const DEFAULT_SIDEBAR = 440;
export const MIN_SIDEBAR = 360;
export const MIN_STAGE = 420;

export type InsertStatus = "inserted" | "noimage" | "busy" | "loading" | "missing";
/** post: tylko puste pole, append: dopisz do tekstu w polu, thread: dodaj kolejny post wątku. */
export type InsertMode = "post" | "append" | "thread";
export type AiAction = "shorten" | "hooks" | "polish";

export function runningOnDesktop(): boolean {
  return isTauri();
}

function message(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error) return new Error(error);
  return new Error(fallback);
}

async function call<T>(command: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw message(error, fallback);
  }
}

/** Szerokość panelu mieszcząca się w oknie (ta sama reguła co w Rust). */
export function clampSidebar(requested: number, windowWidth: number): number {
  const max = Math.max(MIN_SIDEBAR, windowWidth - MIN_STAGE);
  const wanted = Number.isFinite(requested) ? requested : DEFAULT_SIDEBAR;
  return Math.min(max, Math.max(MIN_SIDEBAR, wanted));
}

export function openTimeline(sidebar: number): Promise<number> {
  return call("open_timeline", { sidebar }, "Nie udało się otworzyć X.");
}

export function goHome(): Promise<void> {
  return call("go_home", {}, "Nie udało się wrócić na stronę główną.");
}

export function setSidebar(width: number): Promise<number> {
  return call("set_sidebar", { width }, "Nie udało się zmienić szerokości panelu.");
}

export function insertIntoX(text: string, mode: InsertMode, media: Media[] = []): Promise<InsertStatus> {
  return call("insert_into_x", { text, mode, media }, "Nie udało się wstawić tekstu w X.");
}

export async function openInBrowser(): Promise<void> {
  if (!isTauri()) {
    window.open(HOME_URL, "_blank", "noopener");
    return;
  }
  await call("open_in_browser", {}, "Nie udało się otworzyć przeglądarki.");
}

export async function notify(title: string, body: string): Promise<void> {
  if (!isTauri()) return;
  await call("notify", { title, body }, "Nie udało się pokazać powiadomienia.");
}

export function exportBackup(json: string, stamp: string): Promise<string> {
  return call("export_backup", { json, stamp }, "Nie udało się zapisać kopii.");
}

// --- kopie automatyczne ---

export function autoBackup(json: string, day: string): Promise<void> {
  return call("auto_backup", { json, day }, "Nie udało się zapisać kopii automatycznej.");
}

export function listAutoBackups(): Promise<string[]> {
  return call("list_auto_backups", {}, "Nie udało się odczytać listy kopii.");
}

export function readAutoBackup(day: string): Promise<string> {
  return call("read_auto_backup", { day }, "Nie udało się odczytać kopii.");
}

export function openAutoBackups(): Promise<void> {
  return call("open_auto_backups", {}, "Nie udało się otworzyć folderu.");
}

// --- praca w tle ---

export function setCloseToTray(enabled: boolean): Promise<void> {
  return call("set_close_to_tray", { enabled }, "Nie udało się zmienić ustawienia.");
}

export function getAutostart(): Promise<boolean> {
  return call("get_autostart", {}, "Nie udało się sprawdzić autostartu.");
}

export function setAutostart(enabled: boolean): Promise<void> {
  return call("set_autostart", { enabled }, "Nie udało się zmienić autostartu.");
}

// --- asystent AI ---

export function aiHasKey(): Promise<boolean> {
  return call("ai_has_key", {}, "Nie udało się sprawdzić klucza.");
}

export function aiSaveKey(key: string): Promise<void> {
  return call("ai_save_key", { key }, "Nie udało się zapisać klucza.");
}

export function aiDeleteKey(): Promise<void> {
  return call("ai_delete_key", {}, "Nie udało się usunąć klucza.");
}

export function aiOllamaModels(): Promise<string[]> {
  return call("ai_ollama_models", {}, "Nie udało się połączyć z Ollama.");
}

export function aiRun(args: {
  provider: "ollama" | "claude";
  model: string;
  action: AiAction;
  text: string;
  limit: number;
}): Promise<string> {
  return call("ai_run", args, "Asystent nie odpowiedział.");
}
