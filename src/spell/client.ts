import { invoke, isTauri } from "@tauri-apps/api/core";
import { buildIssues, candidates, type Issue, type Lang } from "./text";

export class SpellUnavailable extends Error {
  constructor() {
    super("Słownik działa w programie Pulpit X dla Windows.");
  }
}

let warming: Promise<void> | null = null;

/** Ładuje słowniki w Rust. Kolejne wywołania czekają na to samo ładowanie. */
export function warmSpellcheck(): Promise<void> {
  if (!isTauri()) return Promise.reject(new SpellUnavailable());
  if (!warming) {
    warming = invoke<void>("spell_warm").catch((error: unknown) => {
      warming = null;
      throw error instanceof Error ? error : new Error(String(error));
    });
  }
  return warming;
}

/** Rust przyjmuje najwyżej 600 słów naraz, więc dłuższe teksty idą w paczkach. */
export const BATCH = 500;

const suggestionCache = new Map<string, string[]>();
const cacheKey = (lang: Lang, word: string) => `${lang}:${word.normalize("NFC")}`;

/**
 * Szybki przebieg: które słowa są błędne. Podpowiedzi liczą się znacznie dłużej, więc słowa,
 * których jeszcze nie znamy, wracają z `pending` i dostają je później z `suggestFor`.
 */
export async function checkSpelling(text: string, lang: Lang, personal: ReadonlySet<string>): Promise<Issue[]> {
  if (!isTauri()) throw new SpellUnavailable();
  const list = candidates(text, personal);
  const unique = [...new Set(list.map((item) => item.word.normalize("NFC")))];
  const verdicts = new Map<string, string[] | null>();
  for (let start = 0; start < unique.length; start += BATCH) {
    const words = unique.slice(start, start + BATCH);
    const correct = await invoke<boolean[]>("spell_check", { words, lang });
    words.forEach((word, i) => verdicts.set(word, correct[i] === false ? [] : null));
  }
  return buildIssues(list, verdicts).map((issue) => {
    const cached = suggestionCache.get(cacheKey(lang, issue.word));
    return cached ? { ...issue, suggestions: cached } : { ...issue, pending: true };
  });
}

/** Podpowiedzi dla jednego słowa (zapamiętywane). */
export async function suggestFor(word: string, lang: Lang): Promise<string[]> {
  const key = cacheKey(lang, word);
  const cached = suggestionCache.get(key);
  if (cached) return cached;
  const found = await invoke<string[]>("spell_suggest", { word: word.normalize("NFC"), lang });
  if (suggestionCache.size > 4000) suggestionCache.clear();
  suggestionCache.set(key, found);
  return found;
}
