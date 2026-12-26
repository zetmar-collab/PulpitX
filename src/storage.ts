import { DEFAULT_SIDEBAR } from "./desktop";
import type { Lang } from "./spell/text";

const CURRENT = "pulpitx.current";
const DRAFTS = "pulpitx.drafts";
const PERSONAL = "pulpitx.personal";
const LANG = "pulpitx.lang";
const SNIPPETS = "pulpitx.snippets";
const REMINDERS = "pulpitx.reminders";
const SIDEBAR = "pulpitx.sidebar";
const ACTIVE = "pulpitx.active";
const LIMIT = "pulpitx.limit";
const TRAY = "pulpitx.tray";
const AI = "pulpitx.ai";
const IMAGES = "pulpitx.images";

export const MAX_DRAFTS = 200;
export const MAX_SNIPPETS = 40;
export const MAX_TAGS = 8;
/** Największa data, jaką obsługuje JavaScript. Powyżej formatowanie rzuca RangeError. */
const MAX_TIME = 8.64e15;

export type Draft = {
  id: string;
  text: string;
  updatedAt: number;
  /** Zapisany automatycznie przed nadpisaniem tekstu. */
  auto?: boolean;
  /** Przypięty szkic stoi na górze i nie wypada przez limit. */
  pinned?: boolean;
  tags?: string[];
  /** Identyfikatory grafik (pliki trzyma images.ts). */
  images?: string[];
};

export type Snippet = {
  id: string;
  text: string;
};

export type Reminder = {
  id: string;
  at: number;
  text: string;
  /** Termin minął, powiadomienie wysłane. */
  done: boolean;
  /** Minęło, ale użytkownik jeszcze tego nie potwierdził. */
  unseen?: boolean;
  published?: boolean;
  images?: string[];
};

export type AiProvider = "off" | "ollama" | "claude";
export type AiSettings = { provider: AiProvider; ollamaModel: string };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Zwraca false, gdy zapis się nie udał (brak miejsca, zablokowany localStorage). */
function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Odkłada nieczytelny zapis pod osobny klucz, zanim program nadpisze oryginał. */
function keepDamaged(key: string, raw: string) {
  const base = `${key}.uszkodzone`;
  let target = base;
  for (let n = 2; ; n += 1) {
    const existing = read(target);
    if (existing === raw) return;
    if (existing === null) break;
    target = `${base}-${n}`;
  }
  write(target, raw);
}

/** Klucze odłożonych, uszkodzonych zapisów. */
export function damagedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith("pulpitx.") && key.includes(".uszkodzone"));
  } catch {
    return [];
  }
}

function readJson(key: string): unknown {
  const raw = read(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    keepDamaged(key, raw);
    return undefined;
  }
}

function readList(key: string): unknown {
  const value = readJson(key);
  if (value !== undefined && !Array.isArray(value)) keepDamaged(key, read(key) ?? "");
  return value;
}

function newId(): string {
  return typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export { newId };

const DAMAGED_SEEN = "pulpitx.damagedSeen";

/** Czy pojawił się uszkodzony zapis, o którym użytkownik jeszcze nie wie. */
export const hasNewDamage = (): boolean => damagedKeys().length > Number(read(DAMAGED_SEEN) ?? 0);
export const acknowledgeDamage = () => write(DAMAGED_SEEN, String(damagedKeys().length));

/** Surowa zawartość pamięci programu, do ratowania danych po awarii. */
export function rawDump(): string {
  const out: Record<string, string> = {};
  for (const key of Object.keys(localStorage)) if (key.startsWith("pulpitx.")) out[key] = read(key) ?? "";
  return JSON.stringify(out, null, 2);
}

// --- walidacja (wspólna dla localStorage i importu kopii) ---

const validTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_TIME;

/** Klucz słowa w słowniku: małe litery i jedna postać zapisu ogonków (NFC). */
export const wordKey = (word: string): string => word.normalize("NFC").toLocaleLowerCase("pl");

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const tag of value) {
    if (typeof tag !== "string") continue;
    const clean = tag.trim().replace(/^#/, "").slice(0, 30);
    if (clean && !out.some((t) => wordKey(t) === wordKey(clean))) out.push(clean);
  }
  return out.slice(0, MAX_TAGS);
}

export function cleanImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === "string" && /^[\w-]{1,64}$/.test(id)))].slice(0, 4);
}

const imagesField = (value: unknown): { images?: string[] } => {
  const images = cleanImages(value);
  return images.length > 0 ? { images } : {};
};

/** Ten sam szkic = ten sam tekst i te same grafiki. */
export const contentKey = (draft: { text: string; images?: string[] }): string =>
  JSON.stringify([draft.text, draft.images ?? []]);

export function cleanLang(value: unknown): Lang {
  return value === "pl" || value === "en" || value === "both" ? value : "both";
}

export function cleanWords(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const word of value) {
    if (typeof word !== "string") continue;
    const key = wordKey(word.trim());
    if (key.length > 1 && key.length <= 64 && !out.includes(key)) out.push(key);
  }
  return out;
}

export function cleanDrafts(value: unknown): Draft[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((d): d is Draft => typeof d?.text === "string" && (d.text.trim() !== "" || cleanImages(d.images).length > 0))
    .map((d) => ({
      id: typeof d.id === "string" && d.id ? d.id : newId(),
      text: d.text,
      updatedAt: validTime(d.updatedAt) ? d.updatedAt : Date.now(),
      ...(d.auto ? { auto: true } : {}),
      ...(d.pinned === true ? { pinned: true } : {}),
      ...(cleanTags(d.tags).length > 0 ? { tags: cleanTags(d.tags) } : {}),
      ...imagesField(d.images),
    }));
}

export function cleanSnippets(value: unknown): Snippet[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is Snippet => typeof s?.text === "string" && s.text.trim() !== "")
    .map((s) => ({ id: typeof s.id === "string" && s.id ? s.id : newId(), text: s.text }));
}

export function cleanReminders(value: unknown): Reminder[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Reminder => validTime(r?.at) && typeof r?.text === "string")
    .map((r) => ({
      id: typeof r.id === "string" && r.id ? r.id : newId(),
      at: r.at,
      text: r.text,
      done: r.done === true,
      ...(r.unseen === true ? { unseen: true } : {}),
      ...(r.published === true ? { published: true } : {}),
      ...imagesField(r.images),
    }));
}

// --- odczyt i zapis ---

export const loadCurrent = (): string => read(CURRENT) ?? "";
export const saveCurrent = (text: string) => write(CURRENT, text);

export const loadImages = (): string[] => cleanImages(readList(IMAGES));
export const saveImages = (ids: string[]) => write(IMAGES, JSON.stringify(ids));

export const loadLang = (): Lang => cleanLang(readJson(LANG));
export const saveLang = (lang: Lang) => write(LANG, JSON.stringify(lang));

export const loadPersonal = (): string[] => cleanWords(readList(PERSONAL));
export const savePersonal = (words: string[]) => write(PERSONAL, JSON.stringify(words));

export const loadDrafts = (): Draft[] => cleanDrafts(readList(DRAFTS));
export const saveDrafts = (drafts: Draft[]) => write(DRAFTS, JSON.stringify(drafts));

export const loadSnippets = (): Snippet[] => cleanSnippets(readList(SNIPPETS));
export const saveSnippets = (snippets: Snippet[]) => write(SNIPPETS, JSON.stringify(snippets));

export const loadReminders = (): Reminder[] => cleanReminders(readList(REMINDERS));
export const saveReminders = (reminders: Reminder[]) => write(REMINDERS, JSON.stringify(reminders));

export function loadSidebar(): number {
  const value = readJson(SIDEBAR);
  return typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_SIDEBAR;
}
export const saveSidebar = (width: number) => write(SIDEBAR, JSON.stringify(Math.round(width)));

export const loadActive = (): string | null => read(ACTIVE) || null;
export const saveActive = (id: string | null) => write(ACTIVE, id ?? "");

export const PREMIUM_LIMIT = 25_000;
export const loadLimit = (): number => (readJson(LIMIT) === PREMIUM_LIMIT ? PREMIUM_LIMIT : 280);
export const saveLimit = (limit: number) => write(LIMIT, JSON.stringify(limit));

export const loadTray = (): boolean => readJson(TRAY) === true;
export const saveTray = (on: boolean) => write(TRAY, JSON.stringify(on));

export function loadAi(): AiSettings {
  const value = readJson(AI) as Partial<AiSettings> | null | undefined;
  return {
    provider: value?.provider === "ollama" || value?.provider === "claude" ? value.provider : "off",
    ollamaModel: typeof value?.ollamaModel === "string" ? value.ollamaModel : "",
  };
}
export const saveAi = (settings: AiSettings) => write(AI, JSON.stringify(settings));

// --- szkice ---

/**
 * Pilnuje limitu szkiców. Najpierw wypadają najstarsze zapisane automatycznie, potem najstarsze
 * zwykłe. Przypięte i `keepId` nie wypadają nigdy, nawet gdy lista przekroczy limit.
 */
export function trimDrafts(drafts: Draft[], keepId?: string): { drafts: Draft[]; dropped: number } {
  const excess = drafts.length - MAX_DRAFTS;
  if (excess <= 0) return { drafts, dropped: 0 };
  const removable = drafts
    .filter((d) => !d.pinned && d.id !== keepId)
    .sort((a, b) => Number(b.auto ?? false) - Number(a.auto ?? false) || a.updatedAt - b.updatedAt)
    .slice(0, excess);
  const gone = new Set(removable.map((d) => d.id));
  return { drafts: drafts.filter((d) => !gone.has(d.id)), dropped: gone.size };
}

/**
 * Dodaje szkic na początek listy (bez duplikatów treści; etykiety i przypięcie zostają).
 * Zwraca nową listę, liczbę szkiców usuniętych przez limit i id szkicu.
 */
export function addDraft(
  drafts: Draft[],
  text: string,
  auto = false,
  now = Date.now(),
  images: string[] = [],
): { drafts: Draft[]; dropped: number; id: string } {
  const key = contentKey({ text, images });
  const same = drafts.find((draft) => contentKey(draft) === key);
  const draft: Draft = {
    id: same?.id ?? newId(),
    text,
    updatedAt: now,
    ...(auto ? { auto: true } : {}),
    ...(same?.pinned ? { pinned: true } : {}),
    ...(same?.tags ? { tags: same.tags } : {}),
    ...imagesField(images),
  };
  const all = [draft, ...drafts.filter((d) => contentKey(d) !== key)];
  return { ...trimDrafts(all, draft.id), id: draft.id };
}

/** Zapisuje nową treść w istniejącym szkicu. Zwraca null, gdy takiego szkicu już nie ma. */
export function updateDraft(drafts: Draft[], id: string, text: string, now = Date.now(), images: string[] = []): Draft[] | null {
  const current = drafts.find((d) => d.id === id);
  if (!current) return null;
  const { auto: _auto, images: _images, ...rest } = current;
  return [{ ...rest, text, updatedAt: now, ...imagesField(images) }, ...drafts.filter((d) => d.id !== id)];
}

/** Małe litery bez ogonków, żeby „zolw” znalazło „żółw”. */
const searchKey = (text: string): string =>
  text.toLocaleLowerCase("pl").replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");

/** Szkice pasujące do szukanego tekstu i etykiety; przypięte na górze. */
export function filterDrafts(drafts: Draft[], query: string, tag: string | null): Draft[] {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  return drafts
    .filter((d) => !tag || (d.tags ?? []).some((t) => wordKey(t) === wordKey(tag)))
    .filter((d) => {
      const hay = searchKey(`${d.text} ${(d.tags ?? []).join(" ")}`);
      return words.every((word) => hay.includes(word));
    })
    .sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
}

export function allTags(drafts: Draft[]): string[] {
  return cleanAllTags(drafts.flatMap((d) => d.tags ?? [])).sort((a, b) => a.localeCompare(b, "pl"));
}

function cleanAllTags(tags: string[]): string[] {
  return [...new Map(tags.map((tag) => [wordKey(tag), tag])).values()];
}

// --- kopia zapasowa ---

export type Backup = {
  app: "pulpitx";
  version: 1;
  exportedAt: string;
  current: string;
  lang: Lang;
  drafts: Draft[];
  personal: string[];
  snippets: Snippet[];
  reminders: Reminder[];
};

export type BackupState = Omit<Backup, "app" | "version" | "exportedAt">;

export function buildBackup(state: BackupState, now = new Date()): Backup {
  return { app: "pulpitx", version: 1, exportedAt: now.toISOString(), ...state };
}

export function parseBackup(raw: string): BackupState {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("To nie jest plik kopii Pulpit X.");
  }
  if (typeof data !== "object" || data === null || (data as { app?: unknown }).app !== "pulpitx") {
    throw new Error("To nie jest plik kopii Pulpit X.");
  }
  const d = data as Record<string, unknown>;
  return {
    current: typeof d.current === "string" ? d.current : "",
    lang: cleanLang(d.lang),
    drafts: cleanDrafts(d.drafts),
    personal: cleanWords(d.personal),
    snippets: cleanSnippets(d.snippets),
    reminders: cleanReminders(d.reminders),
  };
}

export type MergeResult = BackupState & { skipped: { drafts: number; snippets: number } };

/**
 * Scala kopię z obecnymi danymi, niczego nie kasując: własne rzeczy zostają zawsze, a z kopii
 * dochodzi tyle, ile mieści limit (reszta jest policzona w `skipped`). Tekst z kopii trafia do
 * edytora tylko wtedy, gdy edytor jest pusty; w przeciwnym razie zostaje szkicem.
 */
export function mergeBackup(mine: BackupState, theirs: BackupState): MergeResult {
  const texts = new Set(mine.drafts.map(contentKey));
  const ids = new Set(mine.drafts.map((d) => d.id));
  const extra: Draft[] = [];
  const offer = (draft: Draft) => {
    if (texts.has(contentKey(draft))) return;
    texts.add(contentKey(draft));
    const id = ids.has(draft.id) ? newId() : draft.id;
    ids.add(id);
    extra.push({ ...draft, id });
  };
  let current = mine.current;
  if (theirs.current.trim()) {
    if (!mine.current.trim()) current = theirs.current;
    else if (theirs.current !== mine.current) offer({ id: newId(), text: theirs.current, updatedAt: Date.now(), auto: true });
  }
  [...theirs.drafts].sort((a, b) => b.updatedAt - a.updatedAt).forEach(offer);
  const draftRoom = Math.max(0, MAX_DRAFTS - mine.drafts.length);

  const snippetTexts = new Set(mine.snippets.map((s) => s.text));
  const snippetIds = new Set(mine.snippets.map((s) => s.id));
  const extraSnippets: Snippet[] = [];
  for (const snippet of theirs.snippets) {
    if (snippetTexts.has(snippet.text)) continue;
    snippetTexts.add(snippet.text);
    const id = snippetIds.has(snippet.id) ? newId() : snippet.id;
    snippetIds.add(id);
    extraSnippets.push({ ...snippet, id });
  }
  const snippetRoom = Math.max(0, MAX_SNIPPETS - mine.snippets.length);

  const reminderIds = new Set(mine.reminders.map((r) => r.id));
  const extraReminders = theirs.reminders.filter((r) => {
    if (reminderIds.has(r.id)) return false;
    reminderIds.add(r.id);
    return true;
  });
  return {
    current,
    lang: mine.lang,
    drafts: [...mine.drafts, ...extra.slice(0, draftRoom)].sort((a, b) => b.updatedAt - a.updatedAt),
    personal: cleanWords([...mine.personal, ...theirs.personal]),
    snippets: [...mine.snippets, ...extraSnippets.slice(0, snippetRoom)],
    reminders: [...mine.reminders, ...extraReminders],
    skipped: {
      drafts: Math.max(0, extra.length - draftRoom),
      snippets: Math.max(0, extraSnippets.length - snippetRoom),
    },
  };
}

/** Czy jest co zapisywać w automatycznej kopii. */
export function hasContent(state: BackupState): boolean {
  return Boolean(
    state.current.trim() || state.drafts.length || state.personal.length || state.snippets.length || state.reminders.length,
  );
}

/** Dzień w czasie lokalnym: 2026-11-26. */
export const dayStamp = (now = new Date()): string => fileStamp(now).slice(0, 10);

/** Znacznik czasu do nazwy pliku: 2026-11-26_1430. */
export function fileStamp(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}`;
}
