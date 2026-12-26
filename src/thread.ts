import { POST_LIMIT, postLength } from "./spell/text";

export type ThreadOptions = {
  numbering: boolean;
  limit?: number;
};

const SEPARATOR = /^[ \t]*-{3,}[ \t]*$/m;
const SENTENCE_END = /(?:[.!?…]["”»)]*\s*$|\n\s*$)/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Ile kolejnych elementów od `start` mieści się w limicie. Zasięg najpierw się podwaja, potem
 * zawęża połowieniem, więc długi tekst (konto Premium) nie jest liczony od nowa po każdym słowie.
 */
function fitCount(items: string[], start: number, budget: number): number {
  const fits = (count: number) => postLength(items.slice(start, start + count).join("").trim()) <= budget;
  const max = items.length - start;
  if (max <= 0 || !fits(1)) return 0;
  let low = 1;
  let high = 2;
  while (high <= max && fits(high)) {
    low = high;
    high *= 2;
  }
  high = Math.min(high, max + 1);
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** Tnie bardzo długie „słowo” (np. ciąg bez spacji) na kawałki mieszczące się w limicie. */
function hardSplit(word: string, budget: number): string[] {
  const letters = [...segmenter.segment(word)].map((item) => item.segment);
  const pieces: string[] = [];
  for (let at = 0; at < letters.length; ) {
    const count = Math.max(1, fitCount(letters, at, budget));
    pieces.push(letters.slice(at, at + count).join(""));
    at += count;
  }
  return pieces;
}

function packSegment(text: string, budget: number): string[] {
  const words = text.match(/\S+\s*/g) ?? [];
  const parts: string[] = [];
  let at = 0;
  while (at < words.length) {
    const count = fitCount(words, at, budget);
    if (count === 0) {
      const word = words[at];
      const pieces = hardSplit(word.trim(), budget);
      parts.push(...pieces.slice(0, -1));
      // Końcówka może się jeszcze zmieścić z następnymi słowami.
      words[at] = pieces[pieces.length - 1] + word.slice(word.trimEnd().length);
      if (pieces.length === 1) {
        parts.push(pieces[0]);
        at += 1;
      }
      continue;
    }
    let end = at + count;
    if (end < words.length) {
      // Wolimy ciąć po końcu zdania lub akapitu, jeśli jest w drugiej połowie fragmentu.
      for (let i = end; i > at + Math.floor(count / 2); i -= 1) {
        if (SENTENCE_END.test(words[i - 1])) {
          end = i;
          break;
        }
      }
    }
    const part = words.slice(at, end).join("").trim();
    if (part) parts.push(part);
    at = end;
  }
  return parts;
}

/**
 * Dzieli tekst na posty wątku. Linia z samym „---” wymusza podział.
 * Przy numeracji każdy post dostaje dopisek „ 1/3”, a limit uwzględnia jego długość.
 */
export function splitThread(text: string, { numbering, limit = POST_LIMIT }: ThreadOptions): string[] {
  const segments = text.split(SEPARATOR).map((s) => s.trim()).filter(Boolean);
  const pack = (reserve: number) =>
    segments.flatMap((segment) => packSegment(segment, Math.max(20, limit - reserve)));
  if (!numbering) return pack(0);
  // Od 100 postów dopisek ma więcej cyfr, więc trzeba zostawić na niego więcej miejsca.
  for (let digits = 2; ; digits += 1) {
    const parts = pack(2 * digits + 2);
    if (parts.length < 2) return parts;
    if (String(parts.length).length <= digits) return parts.map((part, i) => `${part} ${i + 1}/${parts.length}`);
  }
}

/** „1 post”, „3 posty”, „5 postów”, „22 posty”. */
export function postsLabel(count: number): string {
  if (count === 1) return "1 post";
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} posty`;
  return `${count} postów`;
}
